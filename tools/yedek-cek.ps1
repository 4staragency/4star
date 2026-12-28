# 4STAR: sunucudaki gece yedeklerini bu bilgisayara kopyalar (Belgeler\4STAR-Yedek). Son 30 dosya saklanır.
# Görev Zamanlayıcı'da "4STAR yedek çek" görevi her gün çalıştırır. Elle de çalıştırılabilir.
$ErrorActionPreference = 'Stop'
$key = Join-Path $env:USERPROFILE '.ssh\4star_srv'
$dest = Join-Path ([Environment]::GetFolderPath('MyDocuments')) '4STAR-Yedek'
$log = Join-Path $dest 'yedek-cek.log'
New-Item -ItemType Directory -Force $dest | Out-Null
try {
  $list = & ssh -i $key -p 23422 -o BatchMode=yes -o ConnectTimeout=20 root@92.119.78.74 'ls -1 /var/backups/4star/'
  foreach ($f in ($list | Where-Object { $_ -match '^4star-\d{8}-\d{4}\.tar\.gz$' })) {
    $local = Join-Path $dest $f
    if (-not (Test-Path -LiteralPath $local)) {
      & scp -i $key -P 23422 -o BatchMode=yes -q "root@92.119.78.74:/var/backups/4star/$f" $local
      if ($LASTEXITCODE -ne 0) { throw "kopyalanamadi: $f" }
      Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) indirildi $f"
    }
  }
  Get-ChildItem -LiteralPath $dest -Filter '4star-*.tar.gz' | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item -Force
} catch {
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) HATA $($_.Exception.Message)"
  exit 1
}
