---
name: kali
description: Control the user's Kali Linux from chat - by default the WSL distro "kali-linux" (full kali-linux-large toolset), with a VirtualBox VM "kali" as backup. Run commands and Kali tools, install packages, run long scans. Use when the user asks to do anything "in Kali" or wants to run security tools (nmap, metasploit, theHarvester, spiderfoot, sqlmap, gobuster, hydra...) against their own systems or an authorized scope.
---

# Kali control

The user talks; you drive Kali. **Default: WSL Kali.** Use the VM only when the user asks for it or needs what WSL lacks (full desktop, its own network card on the host-only lab network).

## WSL Kali (default)

Paths like `scripts/kwsl.sh` are relative to this skill's folder (where this SKILL.md is). Values below (distro user, VM IPs, sizes) describe the original setup: check and adjust them for your PC.

| What | How |
|---|---|
| Run as user `x` | `scripts/kwsl.sh run <<'K'` … `K` |
| Run as root (apt, raw-socket scans like `nmap -sS`/`-O`) | `kwsl.sh root <<'K'` … `K` (no password needed) |
| Status / stop | `kwsl.sh status`, `kwsl.sh stop` (frees its memory) |
| Windows files | `/mnt/c/...`; `kwsl.sh shell-path 'C:\path'` converts a path |

- Always send the script on stdin (heredoc with quoted `'K'`). `wsl.exe -- bash -c '…'` re-parses quotes and `$vars` and breaks silently.
- Distro `kali-linux`, Kali 2026.3, user `x` (sudo needs a password: use `kwsl.sh root` instead), home `/home/x`, systemd on, ~850 GB free. Installed: `kali-linux-default`, `-headless`, `-large` (nmap, msfconsole, theHarvester, recon-ng, spiderfoot, amass, dnsrecon, whois, exiftool, shodan, sqlmap, gobuster, hydra, tmux, pipx...).
- Starts on first command, stops by itself after idle; nothing to boot.
- Networking is WSL's NAT (`172.25.x.x`): internet and TCP scans of LAN hosts work; ARP/host discovery and raw L2 tricks on the home LAN don't. If the user needs that, suggest `networkingMode=mirrored` in `%USERPROFILE%\.wslconfig` (ask first, needs `wsl --shutdown`), or use the VM.
- Save work under `~/work/<topic>/`; pull results to Windows via `/mnt/c/...` only when useful.
- No GUI screenshots here. For GUI tools use the VM.

## Workflow

1. Run what the user asked with `kwsl.sh run`/`root`.
2. Long jobs (scans, `apt full-upgrade`, cracking): Bash tool's `run_in_background`, or tmux inside Kali (`tmux new -d -s job1 '<cmd> 2>&1 | tee ~/work/job1.log'`) and read the log later. Never leave something running unannounced.
3. Interactive tools: drive non-interactively (`msfconsole -q -x 'use …; set …; run; exit'`) or via tmux `send-keys` + `capture-pane`.
4. Report results briefly; keep large output in files.
5. WSL has no snapshots. Before risky system changes, offer `wsl --export kali-linux <file>.tar` (several GB, ask first) or do it in the VM.

## Rules

- **Targets:** only scan, attack or brute-force systems the user owns or is clearly authorized to test (their machines, their own domains, localhost, a CTF/lab or bug-bounty scope they name). For any public IP/domain not obviously theirs, ask for confirmation of authorization first. Never DoS, mass-scan the internet, or target third parties.
- **OSINT on people:** only the user's own footprint (their handles, emails, domains). Don't look up, de-anonymize or compile details on other private individuals.
- **Home network:** allowed on request, but say what will be touched (range, intensity) before anything noisier than a ping/top-ports scan.
- Downloads into Kali (apt, official GitHub tools via pipx) are fine on request; untrusted binaries or scripts from random sites: say what and from where first. Never install tools that read browser cookies or saved logins.
- Never echo the user's passwords.

## VM backup (VirtualBox "kali")

Use `scripts/kalivm.sh <start [gui]|stop|kill|status|ip|wait-ssh|snap NAME|snaps|restore NAME|screenshot OUT.png>`, then `ssh kali '<cmd>'` (user `kali`, passwordless sudo).

- Kali 2026.3, 8 GB RAM, 4 CPUs. NIC1 NAT with `127.0.0.1:2222 -> 22`; NIC2 host-only `192.168.56.101` (host `192.168.56.1`). Key `~/.ssh/kali_vm`.
- Snapshots: `factory` (as imported), `clean` (SSH, sudo, auto-login). Desktop auto-logs in, so `screenshot` shows XFCE ~30 s after boot.
- Hyper-V/WSL2 is active, so VirtualBox is slow-ish. **Never use live snapshots** (`--live` froze the VM 15+ min and hung VBoxSVC); `kalivm.sh snap` shuts down first.
- `stop` powers off via SSH. If VBoxSVC hangs, kill only the kali `VBoxHeadless.exe` tree (`--comment kali`); other VMs are the user's: never touch them.
- `kill` and `restore` lose unsaved state: confirm first unless the user asked.
- Stop the VM when done; it holds 8 GB of RAM while running.
