# Nebula Control · Ender-3 V3 KE

**English** · [Türkçe](README.tr.md)

An independent local network dashboard for the Creality Ender-3 V3 KE (F005), with Turkish and English interfaces. Monitor prints in your browser, preview G-code files in 3D, and manage files on your printer.

[Manual setup](#manual) · [AI agent setup](#agent) · [Install on the printer](#device) · [Restore](#restore) · [License](LICENSE)

![Nebula Control in English showing the build plate, temperatures, bed mesh and motion controls](docs/panel-en.png)

*The English interface on an idle Ender-3 V3 KE. The camera was disconnected. Device name, local IP and recent filenames are blurred.*

<details>
<summary>View the Turkish interface</summary>

![Nebula Control · Turkish](docs/panel-tr.png)

</details>

| How you want to use it | Requirements | Changes to the printer |
|---|---|---|
| Run on your computer | Python 3 and a modern browser | None |
| Set up with an AI agent | A coding agent with terminal access | None by default |
| Serve the panel from the printer’s IP address | Git, Bash, SSH and a compatible Nebula Pad | Replaces the web interface |

For your first trial, we recommend running the panel on your computer. **The panel can send real commands to your printer.** Use it only on a trusted local network. Keep the HTTP and WebSocket ports off the public internet.

<a id="manual"></a>
## 1. Manual setup

### Download the files

[Download the ZIP archive](https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control/archive/refs/heads/main.zip), extract it, and open a terminal in the folder containing `index.html`. If you use Git, you can get the same files with these commands.

```sh
git clone https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control.git
cd ender-3-v3-ke-nebula-control
```

### Start the local server

On Windows, run the following command in PowerShell. If `py` is unavailable, use `python` instead.

```powershell
py -3 -m http.server 8080 --bind 127.0.0.1
```

On macOS and Linux, use the following command.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

### Connect to your printer

1. Connect your computer and printer to the same local network. Find the printer’s IP address in its network settings.
2. Leave the terminal open and visit [http://127.0.0.1:8080/](http://127.0.0.1:8080/). Opening `index.html` directly may prevent the browser from loading the G-code worker.
3. Enter just the device IP address under **Settings → Printer IP** and save it. On first launch, the panel stays disconnected until you enter an address.
4. Compare the connection indicator, temperatures and print status with the printer’s display. Open the **3D** preview of an existing model under Files. You can test the preview without starting a print.
5. Optionally, add the camera stream URL under Settings. The panel also works without a camera.

Press **Ctrl+C** in the terminal to stop the local server. To start it again, run the server command from the same folder. This method leaves the printer’s own web page unchanged.

<a id="agent"></a>
## 2. AI agent setup

Paste the text below into a coding agent with terminal and file access. If you do not know the printer’s IP address, leave that field blank. Keep SSH passwords, private keys and GitHub access tokens out of the conversation.

```text
Install https://github.com/kavakliyigitcan/ender-3-v3-ke-nebula-control on my computer.
Mode: Local computer
Printer IP: <enter the local printer IP here>

1. Check my operating system, existing project folder, Git and Python 3.
   If the repository is missing, clone it or extract the GitHub ZIP into a new
   folder. Do not delete, overwrite or upload my existing work.
2. Read README.md, LICENSE and NOTICE. Review any scripts before running them.
   If Node.js is available, run node tests/run.cjs and report failing tests.
3. Start a Python HTTP server in the folder containing index.html, bound only
   to 127.0.0.1. Use a free port if 8080 is busy. Do not stop existing processes.
4. Confirm HTTP 200 for the home page, js/app.js and workers/gcode-worker.js.
   If you have browser access, open the panel and enter the IP I supplied in
   Settings. If it is missing, do not guess it or scan the network.
5. Only check status, temperatures, file listing and 3D preview. Do not start
   a print, move or heat the printer, calibrate it, delete files or restart it.
   Do not connect via SSH or modify files on the device.
6. Report the panel URL, installation folder, test results, anything you could
   not verify, and how to stop and restart the server.
```

For **installation on the printer with an agent**, verify the local panel first. Then submit the following as a separate task.

```text
Now install Nebula Control as the web panel on my Ender-3 V3 KE.
Target: <printer IP or previously verified SSH connection alias>
Follow the device installation and restore sections in README.md.
First verify the device identity, firmware version, idle status, directory
layout, free space and SSH host key. Keep passwords and keys out of chat.
Make an independent backup of the current interface, validate the archive
and tell me where it is stored. Stop if a print is active or paused, the
device cannot be verified, the backup is incomplete or the layout differs.
Review the scripts, verify the staged package and confirm the device is
still idle immediately before switching.
Change only the web panel. Leave firmware, Klipper, the camera, telemetry
service and print files untouched. Do not reboot or start a print.
After installation, compare the served HTTP files with the package.
Test the WebSocket connection and 3D preview. Report results and how to restore.
```

<a id="device"></a>
## 3. Install on the printer

Use this section only if you want to open the panel directly from the printer’s IP address. The reference device is an **Ender-3 V3 KE F005 running firmware 1.1.0.17**. Other printers or customized installations may use different paths.

Run these commands from the root of your Git clone in the same **Git Bash**, Linux or macOS terminal session. Windows PowerShell 5.1 can alter binary archive data during redirection. Use Bash for the archive commands below. Stop if any step fails.

### Preflight checks and independent backup

Check the device display and confirm that the printer is **idle**. Do not install during an active or paused print. SSH access must already be configured. Verify the server’s host key against a trusted record.

```bash
read -r -p "SSH target (user@IP or configured alias): " TARGET
ssh "$TARGET" 'ls -la /usr/share/frontend && df -k /usr/share/frontend /usr/data /tmp'
git status --short
git rev-parse HEAD
```

The script expects an existing Creality backup or, on first installation, the original `index.html` and `static/` directory. The `git archive` command below excludes uncommitted local changes. Check the version you intend to install before continuing.

```bash
BACKUP="../nebula-frontend-$(date +%Y%m%d-%H%M%S).tar.gz"
ssh "$TARGET" 'cd /usr/share/frontend || exit 1
set -- index.html
for f in static favicon.ico mylogo.png assets css js vendor workers; do
  if [ -e "$f" ]; then set -- "$@" "$f"; fi
done
tar -czf - "$@"' > "$BACKUP" && tar -tzf "$BACKUP"
```

Confirm that the listing contains `index.html` and the current theme’s files. The archive stays on your computer. It excludes the `downloads/` directory containing print files.

### Transfer and check the package

```bash
STAGE="/tmp/nebula-stage-$(date +%s)"
set -o pipefail
git archive --format=tar HEAD index.html assets css js vendor workers deploy |
  ssh "$TARGET" "mkdir -m 700 '$STAGE' && cd '$STAGE' && tar -xf -"
ssh "$TARGET" "cd '$STAGE' && ls -l index.html assets css js vendor workers deploy"
```

Confirm once more that the printer is idle. The following command replaces the web interface.

```bash
ssh "$TARGET" "sh '$STAGE/deploy/backup_and_deploy.sh' '$STAGE'"
```

Check for the message `Frontend switch complete`. Open the printer’s HTTP address in your browser, refresh with **Ctrl+F5**, and test the connection and 3D preview again. The temporary directory may disappear after a restart. Keep your Git clone and independent backup for recovery.

<a id="restore"></a>
### Restore the original Creality panel

[rollback.sh](deploy/rollback.sh) verifies the device’s `/usr/data/nebula_stock_frontend_backup` directory and restores the factory web panel. It does not automatically restore the independent archive on your computer or a previous custom panel. Run it in the same Bash session while the printer is idle. In a new session, set `TARGET` again first.

```bash
ssh "$TARGET" 'sh -s' < deploy/rollback.sh
```

If backup verification fails or a `.nebula-switch` directory exists, do not bypass the check. Preserve the backups and the switch directory. Automatic recovery after power loss is not guaranteed.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The local page does not open | Check that the server is running in the terminal. If 8080 is busy, change both the command and URL to use 8081. |
| The panel opens but the printer is offline | Check the address under Settings and confirm both devices are on the same network. The panel uses HTTP and WebSocket port 9999. |
| The 3D model is missing | Open the page over HTTP. Check browser WebGL support and whether the worker file loads. |
| The camera is blank | Check the camera URL and confirm that the stream opens in a browser. |
| An older version appears | Refresh with Ctrl+F5 or Cmd+Shift+R on macOS. |

## Print tracking

- The nozzle marker shows the last received XYZ position. Layer number, Z height and the active object constrain matching against the G-code toolpath.
- **Packet** shows the interval between successive position messages. **Render** shows the time from processing a message to the return of the WebGL render call. Total delay between the physical nozzle and the display requires a separate measurement.
- A Web Worker parses G-code. The viewer may omit some lines in large models to stay within its memory budget. The preview estimates the deposited material.
- The same panel provides temperature graphs, bed measurements, file management and an optional camera view.

The reference device is an Ender-3 V3 KE F005 running firmware 1.1.0.17. Compatibility with other models and versions has not been verified. Creality did not publish this project. The repository excludes manufacturer firmware, real print logs and device backups.

## Tests

Run with Node.js without installing additional packages.

```sh
node tests/run.cjs
```

The tests use a simulated connection, chart components and synthetic G-code. They do not connect to a real printer. Verify hardware behavior and physical synchronization separately.

## License

The original code, documentation and illustration are licensed under [PolyForm Noncommercial 1.0.0](LICENSE). Personal and noncommercial use, modification and redistribution are subject to the license terms. Commercial use requires separate permission from the rights holder unless expressly permitted by the license. Certain educational, government, research and charitable organizations have specific permissions. When distributing the software, retain the license text or its URL and all required notices.

For permission requests, contact [@kavakliyigitcan](https://github.com/kavakliyigitcan).

Three.js r147 is distributed under its own [MIT license](THREE-LICENSE.txt). This project’s commercial restrictions do not change the terms for independent use of Three.js.
