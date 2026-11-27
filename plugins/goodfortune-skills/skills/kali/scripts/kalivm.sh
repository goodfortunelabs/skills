#!/usr/bin/env bash
# Kali VM lifecycle helper (Git Bash on Windows, VirtualBox).
# Usage: kalivm.sh setup <dir-with-7z> | start [gui] | stop | kill | status | ip | wait-ssh
#        snap <name> | snaps | restore <name> | screenshot <out.png> | type <text>
set -euo pipefail
VM=kali
VB="/c/Program Files/Oracle/VirtualBox/VBoxManage.exe"
HOSTONLY="VirtualBox Host-Only Ethernet Adapter"
vb() { "$VB" "$@"; }
state() { vb showvminfo "$VM" --machinereadable 2>/dev/null | sed -n 's/^VMState="\(.*\)"/\1/p'; }

case "${1:-status}" in
  setup)
    dir="${2:?folder with the .7z}"
    cd "$dir"
    z=$(ls kali-linux-*-virtualbox-amd64.7z | head -1)
    [ -d "${z%.7z}" ] || "/c/Program Files/7-Zip/7z.exe" x -y "$z" >/dev/null
    vbox=$(find "$PWD/${z%.7z}" -name '*.vbox' | head -1)
    dest="/c/Users/$USERNAME/VirtualBox VMs"
    target="$dest/$(basename "$(dirname "$vbox")")"
    [ -d "$target" ] || mv "$(dirname "$vbox")" "$dest/"
    vbox="$target/$(basename "$vbox")"
    vb registervm "$(cygpath -w "$vbox")"
    old=$(vb showvminfo "$(cygpath -w "$vbox")" --machinereadable | sed -n 's/^name="\(.*\)"/\1/p')
    vb modifyvm "$old" --name "$VM"
    vb modifyvm "$VM" --memory 8192 --cpus 4 --vram 128 --graphicscontroller vmsvga \
      --nic1 nat --nic2 hostonly --hostonlyadapter2 "$HOSTONLY" \
      --clipboard-mode bidirectional --draganddrop bidirectional
    vb modifyvm "$VM" --natpf1 delete ssh 2>/dev/null || true
    vb modifyvm "$VM" --natpf1 "ssh,tcp,127.0.0.1,2222,,22"
    vb showvminfo "$VM" | grep -E '^(Name|Memory size|Number of CPUs|NIC [12]):' ;;
  start)  [ "$(state)" = running ] && echo running || vb startvm "$VM" --type "${2:-headless}" ;;
  stop)   ssh -o BatchMode=yes kali 'sudo systemctl poweroff' 2>/dev/null || vb controlvm "$VM" acpipowerbutton; for i in $(seq 60); do [ "$(state)" = poweroff ] && { echo poweroff; exit 0; }; sleep 2; done; echo "still $(state)" ;;
  kill)   vb controlvm "$VM" poweroff ;;
  status) echo "vm: $(state)"; ssh -o BatchMode=yes kali true 2>/dev/null && echo "ssh: ok" || echo "ssh: down" ;;
  ip)     ssh kali "ip -4 -br addr show scope global" ;;
  wait-ssh) for i in $(seq 90); do ssh -o BatchMode=yes kali true 2>/dev/null && { echo "ssh: ok"; exit 0; }; sleep 2; done; echo "ssh: timeout"; exit 1 ;;
  snap)   # live snapshots crawl under Hyper-V (NEM): shut down, snapshot, boot again
          n="${2:?name}"; was=$(state)
          [ "$was" = running ] && "$0" stop
          vb snapshot "$VM" take "$n"
          [ "$was" = running ] && { "$0" start >/dev/null; "$0" wait-ssh; } ;;
  snaps)  vb snapshot "$VM" list 2>/dev/null || echo "(no snapshots)" ;;
  restore) s=$(state); [ "$s" = running ] && { vb controlvm "$VM" poweroff; sleep 3; }
          vb snapshot "$VM" restore "${2:?name}" ;;
  screenshot) vb controlvm "$VM" screenshotpng "$(cygpath -w "${2:?out.png}")" ;;
  type)   vb controlvm "$VM" keyboardputstring "${2:?text}" ;;
  *) sed -n '2,5p' "$0"; exit 1 ;;
esac
