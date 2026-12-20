#!/usr/bin/env python3
"""NEBULA CONTROL — Hybrid Method 1 + Method 2 Klipper Kinematic Bridge (port 9998).
Pure Python 3 stdlib (zero dependencies).
- Method 1 (Fast 66 Hz / 15 ms pre-evaluated XYZ + Extruder gate + G-code file_position)
  for tablets, phones, Performance Mode, and instant toolpath byte-offset locking.
- Method 2 (Raw `trapq` kinematic polynomial horizon pushed ~4 Hz) so 60/120/144/240 Hz
  desktop monitors evaluate exact sub-millimeter kinematics on every native display frame!
- TCP write-buffer backpressure protection prevents queue buildup on backgrounded browser tabs.
- 0% CPU when no browser is connected; strictly read-only (never sends commands to Klipper).
"""
import asyncio
import base64
import collections
import hashlib
import json
import os
import signal
import socket
import struct
import time

HOST = "0.0.0.0"
PORT = 9998
UDS_PATH = "/tmp/klippy_uds"
TICK_INTERVAL = 0.015  # ~66 Hz (15 ms) + TCP_NODELAY + raw trapq horizon
TRAPQ_JITTER_DELAY = 0.26  # 260 ms safety margin behind MCU clock -> zero batch starvation
MAX_CLIENTS = 6
MAX_WRITE_BUF = 16384  # Skip pushing to backgrounded/throttled tabs with >16 KB queued
WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

CLOCK_QUERY = (
    json.dumps({
        "id": 2,
        "method": "objects/query",
        "params": {
            "objects": {
                "toolhead": ["estimated_print_time"],
                "motion_report": ["live_position"],
                "virtual_sdcard": ["layer", "file_position"],
            }
        },
    })
    + "\x03"
).encode("ascii")

TRAPQ_SUB = (
    json.dumps({
        "id": 1,
        "method": "motion_report/dump_trapq",
        "params": {
            "name": "toolhead",
            "response_template": {"method": "t"},
        },
    })
    + "\x03"
    + json.dumps({
        "id": 3,
        "method": "motion_report/dump_trapq",
        "params": {
            "name": "extruder",
            "response_template": {"method": "e"},
        },
    })
    + "\x03"
).encode("ascii")

clients = set()
stop_flag = False
trapq = collections.deque(maxlen=4000)
ext_trapq = collections.deque(maxlen=4000)
pending_tq_push = collections.deque(maxlen=120)
clock_offset = None
fallback_pos = None
current_layer = 0
current_fpos = 0


def make_ws_frame(payload: bytes, opcode: int = 0x81) -> bytes:
    n = len(payload)
    if n < 126:
        return bytes([opcode, n]) + payload
    if n < 65536:
        return bytes([opcode, 126]) + struct.pack("!H", n) + payload
    return bytes([opcode, 127]) + struct.pack("!Q", n) + payload


def eval_trapq(pt: float):
    while len(trapq) > 2 and (trapq[0][0] + trapq[0][1]) < (pt - 0.4):
        trapq.popleft()

    last_finished = None
    for mv in trapq:
        t0, dur, v0, acc, pos, d = mv
        if pt < t0:
            break
        if pt <= t0 + dur:
            dt = pt - t0
            dist = (v0 + 0.5 * acc * dt) * dt
            return (
                pos[0] + d[0] * dist,
                pos[1] + d[1] * dist,
                pos[2] + d[2] * dist,
            )
        last_finished = mv

    if last_finished is not None:
        t0, dur, v0, acc, pos, d = last_finished
        dist = (v0 + 0.5 * acc * dur) * dur
        return (
            pos[0] + d[0] * dist,
            pos[1] + d[1] * dist,
            pos[2] + d[2] * dist,
        )
    return None


def eval_extruding(pt: float) -> int:
    while len(ext_trapq) > 2 and (ext_trapq[0][0] + ext_trapq[0][1]) < (pt - 0.4):
        ext_trapq.popleft()
    for mv in ext_trapq:
        t0, dur, v0, acc, _pos, d = mv
        if pt < t0:
            break
        if pt <= t0 + dur:
            dt = pt - t0
            vel = v0 + acc * dt
            return 1 if (d[0] > 0.0 and vel > 0.005) else 0
    return 0


def broadcast_bytes(payload: bytes):
    frame = make_ws_frame(payload)
    dead = []
    for w in list(clients):
        try:
            tr = w.transport
            if tr is not None and tr.get_write_buffer_size() > MAX_WRITE_BUF:
                # Backgrounded tab or congested tablet: drop intermediate frames instead of queuing lag
                continue
            w.write(frame)
        except Exception:
            dead.append(w)
    for w in dead:
        clients.discard(w)


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    if len(clients) >= MAX_CLIENTS:
        writer.close()
        return
    try:
        hdr_raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=3.0)
    except Exception:
        writer.close()
        return

    ws_key = None
    for line in hdr_raw.decode("latin1", "replace").split("\r\n"):
        if line.lower().startswith("sec-websocket-key:"):
            ws_key = line.split(":", 1)[1].strip()
            break
    if not ws_key:
        writer.close()
        return

    accept = base64.b64encode(
        hashlib.sha1((ws_key + WS_MAGIC).encode("ascii")).digest()
    ).decode("ascii")
    resp = (
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
    ).encode("ascii")
    sock_obj = writer.get_extra_info("socket")
    if sock_obj is not None:
        try:
            sock_obj.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass
    writer.write(resp)
    await writer.drain()

    clients.add(writer)
    try:
        while not stop_flag:
            hdr = await reader.readexactly(2)
            op = hdr[0] & 0x0F
            masked = (hdr[1] & 0x80) != 0
            plen = hdr[1] & 0x7F
            if plen == 126:
                plen = struct.unpack("!H", await reader.readexactly(2))[0]
            elif plen == 127:
                plen = struct.unpack("!Q", await reader.readexactly(8))[0]
            if plen > 4096:
                break
            mask = await reader.readexactly(4) if masked else b""
            data = await reader.readexactly(plen) if plen else b""
            if op == 8:
                break
            if op == 9:
                if masked and data:
                    data = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
                writer.write(make_ws_frame(data, opcode=0x8A))
                await writer.drain()
    except Exception:
        pass
    finally:
        clients.discard(writer)
        try:
            writer.close()
        except Exception:
            pass


async def trapq_reader_loop():
    while not stop_flag:
        if not clients or not os.path.exists(UDS_PATH):
            trapq.clear()
            ext_trapq.clear()
            pending_tq_push.clear()
            await asyncio.sleep(0.25)
            continue

        writer = None
        try:
            reader, writer = await asyncio.open_unix_connection(UDS_PATH)
            writer.write(TRAPQ_SUB)
            await writer.drain()
            buf = b""
            while not stop_flag and clients:
                try:
                    chunk = await asyncio.wait_for(reader.read(16384), timeout=0.5)
                except asyncio.TimeoutError:
                    continue
                if not chunk:
                    break
                buf += chunk
                while b"\x03" in buf:
                    raw, buf = buf.split(b"\x03", 1)
                    try:
                        msg = json.loads(raw.decode("utf-8", "replace"))
                    except Exception:
                        continue
                    method = msg.get("method")
                    data = msg.get("params", {}).get("data")
                    if not data:
                        continue
                    if method == "e":
                        for mv in data:
                            if len(mv) >= 6:
                                ext_trapq.append(mv)
                    else:
                        pt_now = (time.monotonic() + clock_offset - TRAPQ_JITTER_DELAY) if clock_offset is not None else 0.0
                        for mv in data:
                            if len(mv) >= 6:
                                trapq.append(mv)
                                t0, dur, v0, acc, pos, d = mv[:6]
                                if t0 + dur >= pt_now - 0.05:
                                    pending_tq_push.append([
                                        round(t0, 4), round(dur, 4), round(v0, 2), round(acc, 1),
                                        round(pos[0], 2), round(pos[1], 2), round(pos[2], 2),
                                        round(d[0], 4), round(d[1], 4), round(d[2], 4)
                                    ])
        except Exception:
            await asyncio.sleep(0.5)
        finally:
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass


async def clock_sync_loop():
    global clock_offset, fallback_pos, current_layer, current_fpos
    reader = writer = None
    while not stop_flag:
        if not clients or not os.path.exists(UDS_PATH):
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass
                reader = writer = None
            clock_offset = None
            await asyncio.sleep(0.3)
            continue

        try:
            if writer is None:
                reader, writer = await asyncio.open_unix_connection(UDS_PATH)
            t_req = time.monotonic()
            writer.write(CLOCK_QUERY)
            await writer.drain()
            raw = await asyncio.wait_for(reader.readuntil(b"\x03"), timeout=0.4)
            t_mid = (t_req + time.monotonic()) * 0.5
            res = json.loads(raw[:-1].decode("utf-8", "replace"))
            st = res.get("result", {}).get("status", {})
            ept = st.get("toolhead", {}).get("estimated_print_time")
            if isinstance(ept, (int, float)) and ept > 0:
                new_off = float(ept) - t_mid
                if clock_offset is None or abs(new_off - clock_offset) > 0.15:
                    clock_offset = new_off
                else:
                    clock_offset = clock_offset * 0.8 + new_off * 0.2
            lp = st.get("motion_report", {}).get("live_position")
            if isinstance(lp, list) and len(lp) >= 3:
                fallback_pos = (float(lp[0]), float(lp[1]), float(lp[2]))
            vsd = st.get("virtual_sdcard", {})
            lyr = vsd.get("layer")
            if isinstance(lyr, int) and lyr >= 0:
                current_layer = lyr
            fp = vsd.get("file_position")
            if isinstance(fp, int) and fp >= 0:
                current_fpos = fp
        except Exception:
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass
                reader = writer = None
        await asyncio.sleep(0.35)


async def broadcast_loop():
    last_payload = None
    last_send_t = 0.0
    while not stop_flag:
        if not clients:
            last_payload = None
            await asyncio.sleep(0.25)
            continue

        pos = None
        ext = None
        pt = None
        if clock_offset is not None and trapq:
            pt = time.monotonic() + clock_offset - TRAPQ_JITTER_DELAY
            pos = eval_trapq(pt)
            if ext_trapq:
                ext = eval_extruding(pt)
        if pos is None:
            pos = fallback_pos

        # Method 2: Push raw kinematic trapq horizon batch whenever available (for 144/240Hz native client evaluation)
        if pending_tq_push and pt is not None:
            batch = []
            while pending_tq_push and len(batch) < 64:
                batch.append(pending_tq_push.popleft())
            tq_msg = json.dumps({"tq": batch, "pt": round(pt, 4), "fp": current_fpos}, separators=(",", ":")).encode("ascii")
            broadcast_bytes(tq_msg)

        # Method 1: Push compact pre-evaluated XYZ + Extruder gate + G-code file_position at ~15 ms
        if pos is not None:
            out = {
                "x": round(pos[0], 2),
                "y": round(pos[1], 2),
                "z": round(pos[2], 2),
                "l": current_layer,
                "fp": current_fpos,
            }
            if pt is not None:
                out["pt"] = round(pt, 4)
            if ext is not None:
                out["e"] = ext
            payload = json.dumps(out, separators=(",", ":")).encode("ascii")
            now = time.monotonic()
            if payload != last_payload or (now - last_send_t) >= 1.0:
                broadcast_bytes(payload)
                last_payload = payload
                last_send_t = now
        await asyncio.sleep(TICK_INTERVAL)


async def main():
    global stop_flag
    loop = asyncio.get_event_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, lambda: globals().__setitem__("stop_flag", True))
        except Exception:
            pass
    server = await asyncio.start_server(handle_client, HOST, PORT)
    tasks = [
        asyncio.ensure_future(trapq_reader_loop()),
        asyncio.ensure_future(clock_sync_loop()),
        asyncio.ensure_future(broadcast_loop()),
    ]
    try:
        while not stop_flag:
            await asyncio.sleep(0.5)
    finally:
        stop_flag = True
        for t in tasks:
            t.cancel()
        server.close()


if __name__ == "__main__":
    asyncio.run(main())
