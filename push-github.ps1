# Push CMLC Audiogram (project + skill) to GitHub as a PRIVATE repo
# Run:  .\push-github.ps1
# Needs: Git for Windows (https://git-scm.com) and GitHub CLI (https://cli.github.com)
#        install fast:  winget install Git.Git ; winget install GitHub.cli
# native tools (git/gh) write normal messages to stderr; do not treat them as fatal
$ErrorActionPreference = "Continue"
Set-Location -Path $PSScriptRoot
$REPO = "cmlc-audiogram"

# reload PATH (so a fresh winget install is found without reopening PowerShell)
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
foreach ($p in @("$env:ProgramFiles\GitHub CLI", "$env:LOCALAPPDATA\Programs\GitHub CLI", "$env:ProgramFiles\Git\cmd")) { if ((Test-Path $p) -and ($env:Path -notlike "*$p*")) { $env:Path += ";$p" } }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Write-Host "Git not found. Run: winget install Git.Git  (then reopen PowerShell)" -ForegroundColor Red; exit 1 }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { Write-Host "GitHub CLI not found. Run: winget install GitHub.cli  (then reopen PowerShell)" -ForegroundColor Red; exit 1 }

# 1) login (opens your browser the first time)
$null = cmd /c "gh auth status >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
  Write-Host "[1/4] Logging in to GitHub (a browser window will open)..." -ForegroundColor Cyan
  gh auth login --hostname github.com --git-protocol https --web
  if ($LASTEXITCODE -ne 0) { Write-Host "Login failed" -ForegroundColor Red; exit 1 }
} else { Write-Host "[1/4] Already logged in to GitHub" -ForegroundColor DarkGray }

# 2) safety check: never push secrets
Write-Host "[2/4] Checking for secrets..." -ForegroundColor Cyan
$bad = Get-ChildItem -Recurse -File -Exclude *.png,*.jpg,*.jpeg -Path . | Where-Object { ($_.FullName -notmatch '\\(\.git|\.wrangler|node_modules)\\') -and ($_.Name -ne 'push-github.ps1') } |
  Select-String -Pattern 'AIza[0-9A-Za-z_-]{30,}','sk-or-v1-[0-9a-f]{20,}','AQ\.[A-Za-z0-9_-]{30,}','BEGIN PRIVATE KEY' -List
if ($bad) { Write-Host "STOP: possible secret found in:" -ForegroundColor Red; $bad | ForEach-Object { Write-Host ("  " + $_.Path) }; exit 1 }

# 3) commit
Write-Host "[3/4] Committing..." -ForegroundColor Cyan
if (-not (Test-Path ".git")) { git init -b main | Out-Null }
$gname = cmd /c "git config user.name 2>nul"
if (-not $gname) { $u = gh api user --jq .login; git config user.name $u; git config user.email "$u@users.noreply.github.com" }
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { git commit -m ("Update CMLC Audiogram " + (Get-Date -Format "yyyy-MM-dd HH:mm")) | Out-Null } else { Write-Host "  nothing new to commit" -ForegroundColor DarkGray }

# 4) create repo (first time) and push
Write-Host "[4/4] Pushing..." -ForegroundColor Cyan
$null = cmd /c "git remote get-url origin >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
  gh repo create $REPO --private --source . --remote origin --push --description "CMLC Audiogram - Thai audiogram video maker (Cloudflare Pages)"
} else {
  git push -u origin main
}
if ($LASTEXITCODE -ne 0) { Write-Host "PUSH FAILED" -ForegroundColor Red; exit 1 }
$login = gh api user --jq .login
Write-Host ""
Write-Host "Done -> https://github.com/$login/$REPO  (private)" -ForegroundColor Green
Write-Host "Next time just run .\push-github.ps1 again to upload new changes." -ForegroundColor DarkGray
