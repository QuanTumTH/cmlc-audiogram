# One-time setup for the Admin page of CMLC Audiogram
#  1) creates a Cloudflare KV namespace (stores the API key permanently)
#  2) binds it in wrangler.toml as SETTINGS
#  3) asks you to type the ADMIN_PASSWORD (saved as an encrypted Cloudflare secret)
#  4) deploys the site
# Run:  .\setup-admin.ps1
$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot
$PROJECT = "bca-visualstudio"
$TITLE = "CMLC_SETTINGS"
$toml = Get-Content -Raw -Path "wrangler.toml"

if ($toml -match 'binding\s*=\s*"SETTINGS"') {
  Write-Host "[1/3] KV binding SETTINGS already in wrangler.toml - skip" -ForegroundColor DarkGray
} else {
  Write-Host "[1/3] Creating KV namespace $TITLE ..." -ForegroundColor Cyan
  $id = $null
  $out = (npx wrangler kv namespace create $TITLE 2>&1 | Out-String)
  Write-Host $out
  $m = [regex]::Match($out, '[0-9a-f]{32}')
  if ($m.Success) { $id = $m.Value }
  if (-not $id) {
    Write-Host "Namespace may already exist - looking it up..." -ForegroundColor Yellow
    $list = (npx wrangler kv namespace list 2>$null | Out-String)
    try {
      $items = $list | ConvertFrom-Json
      foreach ($it in $items) { if ($it.title -like "*$TITLE*") { $id = $it.id } }
    } catch { }
  }
  if (-not $id) { Write-Host "Could not get KV id. Run: npx wrangler login   then try again." -ForegroundColor Red; exit 1 }
  Add-Content -Path "wrangler.toml" -Value "`n# Admin settings (API key stored permanently)`n[[kv_namespaces]]`nbinding = `"SETTINGS`"`nid = `"$id`"`n" -Encoding UTF8
  Write-Host "KV bound: $id" -ForegroundColor Green
}

Write-Host ""
Write-Host "[2/3] Set the ADMIN PASSWORD (type it when asked, it will not be shown)" -ForegroundColor Cyan
npx wrangler pages secret put ADMIN_PASSWORD --project-name $PROJECT
if ($LASTEXITCODE -ne 0) { Write-Host "Setting password failed (try: npx wrangler login)" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "[3/3] Deploying ..." -ForegroundColor Cyan
npx wrangler pages deploy . --project-name $PROJECT
if ($LASTEXITCODE -ne 0) { Write-Host "DEPLOY FAILED" -ForegroundColor Red; exit 1 }
Write-Host ""
Write-Host "Done. Open https://$PROJECT.pages.dev/ and click the lock button to log in as admin." -ForegroundColor Green
Write-Host "To change the admin password later, run:  npx wrangler pages secret put ADMIN_PASSWORD --project-name $PROJECT  then .\deploy.ps1" -ForegroundColor DarkGray
