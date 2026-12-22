$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
npm test
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
vercel deploy
