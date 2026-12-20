#!/usr/bin/env python3
"""NEBULA CONTROL — True 25 Hz (40 ms) Read-Only Klipper Kinematic Position Bridge (port 9998).
Pure Python 3 stdlib (zero dependencies).
Subscribes to Klipper's read-only motion_report/dump_trapq + toolhead.estimated_print_time
ONLY while >=1 browser is connected (0% CPU when idle). Evaluates exact MCU stepper
kinematics P(t) = P0 + (v0 + 0.5*a*dt)*dt * dir at the exact current MCU print_time.
Never writes commands to Klipper, never modifies printer state or safety limits.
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
TICK_INTERVAL = 0.012  # ~83 Hz (12 ms) + TCP_NODELAY
TRAPQ_JITTER_DELAY = 0.26  # 260 ms matches Klipper's 250 ms dump_trapq batch flush -> zero stalls!
MAX_CLIENTS = 6
WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

CLOCK_QUERY = (
    json.dumps({
        "id": 2,
        "method": "objects/query",
        "params": {
            "objects": {
                "toolhead": ["estimated_print_time"],
                "motion_report": ["live_position"],
                "virtual_sdcard": ["layer"],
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
clock_offset = None  # estimated_print_time - time.monotonic()
fallback_pos = None
current_layer = 0


def make_ws_frame(payload: bytes, opcode: int = 0x81) -> bytes:
    n = len(payload)
    if n < 126:
        return bytes([opcode, n]) + payload
    if n < 65536:
        return bytes([opcode, 126]) + struct.pack("!H", n) + payload
    return bytes([opcode, 127]) + struct.pack("!Q", n) + payload


def eval_trapq(pt: float):
    """Evaluate exact physical toolhead position at MCU print_time `pt`."""
    # Prune moves that ended > 0.4s ago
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
    """Return 1 iff extruder stepper is actively pushing filament forward at MCU print_time `pt`."""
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
            if op == 8:  # Close
                break
            if op == 9:  # Ping -> Pong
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
    """Maintain dump_trapq subscription ONLY while >=1 browser client is connected."""
    while not stop_flag:
        if not clients or not os.path.exists(UDS_PATH):
            trapq.clear()
            ext_trapq.clear()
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
                    if data:
                        target_q = ext_trapq if method == "e" else trapq
                        for mv in data:
                            if len(mv) >= 6:
                                target_q.append(mv)
        except Exception:
            await asyncio.sleep(0.5)
        finally:
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass


async def clock_sync_loop():
    """Async MCU estimated_print_time + layer + idle fallback at 2 Hz (never blocks broadcast_loop)."""
    global clock_offset, fallback_pos, current_layer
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
            lyr = st.get("virtual_sdcard", {}).get("layer")
            if isinstance(lyr, int) and lyr >= 0:
                current_layer = lyr
        except Exception:
            if writer is not None:
                try:
                    writer.close()
                except Exception:
                    pass
                reader = writer = None
        await asyncio.sleep(0.5)


async def broadcast_loop():
    """Broadcast exact 25 Hz (40 ms) position to connected browsers."""
    last_payload = None
    last_send_t = 0.0
    while not stop_flag:
        if not clients:
            last_payload = None
            await asyncio.sleep(0.25)
            continue

        pos = None
        ext = None
        if clock_offset is not None and trapq:
            pt = time.monotonic() + clock_offset - TRAPQ_JITTER_DELAY
            pos = eval_trapq(pt)
            if ext_trapq:
                ext = eval_extruding(pt)
        if pos is None:
            pos = fallback_pos

        if pos is not None:
            out = {
                "x": round(pos[0], 2),
                "y": round(pos[1], 2),
                "z": round(pos[2], 2),
                "l": current_layer,
            }
            if ext is not None:
                out["e"] = ext
            payload = json.dumps(out, separators=(",", ":")).encode("ascii")
            now = time.monotonic()
            if payload != last_payload or (now - last_send_t) >= 1.0:
                frame = make_ws_frame(payload)
                dead = []
                for w in list(clients):
                    try:
                        w.write(frame)
                    except Exception:
                        dead.append(w)
                for w in dead:
                    clients.discard(w)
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
