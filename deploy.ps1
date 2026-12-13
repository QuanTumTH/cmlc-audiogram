# Deploy CMLC Audiogram to Cloudflare Pages (OVERWRITES bca-visualstudio)
# Run:  .\deploy.ps1
$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot
$PROJECT = "bca-visualstudio"
Write-Host "Deploying AUDIOGRAM over project: $PROJECT (replaces vMix + check-in site)" -ForegroundColor Yellow
npx wrangler pages deploy . --project-name $PROJECT
if ($LASTEXITCODE -ne 0) { Write-Host "DEPLOY FAILED (try: npx wrangler login)" -ForegroundColor Red; exit 1 }
Write-Host ""
Write-Host "Done -> https://$PROJECT.pages.dev/" -ForegroundColor Green
Write-Host "Note: auto-transcribe needs Workers AI 'AI' binding on this project (wrangler.toml sets it)." -ForegroundColor DarkGray
