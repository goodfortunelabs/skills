# One-time setup inside the Kali VM, run by YOU (it asks for the VM's login password).
# Enables SSH, installs Claude's public key, gives user kali passwordless sudo,
# and makes the host-only NIC (eth1) come up by DHCP. Run with the VM started.
$ErrorActionPreference = 'Stop'
$vb  = 'C:\Program Files\Oracle\VirtualBox\VBoxManage.exe'
$pub = (Get-Content "$env:USERPROFILE\.ssh\kali_vm.pub" -Raw).Trim()

$sec = Read-Host 'Kali login password (fresh image: kali)' -AsSecureString
$pw  = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$pwFile = New-TemporaryFile
Set-Content -Path $pwFile -Value $pw -NoNewline

$guest = @"
set -e
printf '%s\n' '$($pw -replace "'", "'\''")' | sudo -S -p '' bash -c '
  echo "kali ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-claude && chmod 440 /etc/sudoers.d/90-claude
  systemctl enable --now ssh
  nmcli -t -f NAME con show | grep -qx hostonly || nmcli con add type ethernet ifname eth1 con-name hostonly ipv4.method auto ipv4.never-default yes >/dev/null
  nmcli con up hostonly >/dev/null 2>&1 || true
'
mkdir -p ~/.ssh && chmod 700 ~/.ssh
grep -qF '$pub' ~/.ssh/authorized_keys 2>/dev/null || echo '$pub' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
echo BOOTSTRAP_OK
"@

try {
  Write-Host 'Waiting for the VM guest additions (up to 5 min)...'
  for ($i = 0; $i -lt 60; $i++) {
    & $vb guestcontrol kali run --username kali --passwordfile $pwFile --exe /bin/true 2>$null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep 5
  }
  # base64 so no quotes have to survive Windows argument passing
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($guest -replace "`r", '')))
  & $vb guestcontrol kali run --username kali --passwordfile $pwFile --exe /bin/bash -- -c "echo $b64 | base64 -d | bash"
} finally {
  Remove-Item $pwFile -Force
  $pw = $null
}
