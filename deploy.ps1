# مِرْداد — سكربت النشر على Vercel
# يتجاوز خطأ الاسم العربي للجهاز ويستعمل نسخة CLI مضمونة.

$ErrorActionPreference = "Stop"
Write-Host "`n[مِرْداد] جار التحضير للنشر..." -ForegroundColor Cyan

# تجاوز خطأ الـ ByteString في Vercel CLI 69:
# اسم الجهاز العربي (سحاب) يصل إلى رأس HTTP عبر os.hostname().
# نكتب shim قصير يعيد اسمًا إنجليزيًا ونحمّله عبر NODE_OPTIONS.
$shimPath = Join-Path $PSScriptRoot "vercel-hostname-shim.cjs"
Set-Content -Path $shimPath -Encoding ascii -Value "const os=require('os');os.hostname=()=>'DESKTOPDEV';"
$env:NODE_OPTIONS = "--require=$shimPath"
$env:COMPUTERNAME = "DESKTOPDEV"
$env:USERDOMAIN = "WORKGROUP"
$env:USERDOMAIN_ROAMINGPROFILE = "WORKGROUP"
$env:LOGONSERVER = "\\LOCAL"

# ننشر من مجلد مؤقت بأحرف إنجليزية لتجنب مشاكل المسار العربي
$tmp = Join-Path $env:TEMP "mirdad-deploy"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp | Out-Null

$files = @("index.html","style.css","app.js","asr-worker.js","capture-worklet.js","live-audio.js","quran-engine.js","quran-helpers.js","quran-match.js","quran-data.js","sw.js","manifest.json","vercel.json","README.md")
foreach ($f in $files) {
  Copy-Item -Path (Join-Path $PSScriptRoot $f) -Destination $tmp -ErrorAction SilentlyContinue
}

# إن كان هناك .vercel سابق من نشرة سابقة، انسخه ليستمر الربط بنفس المشروع
$vercelCfg = Join-Path $PSScriptRoot ".vercel"
if (Test-Path $vercelCfg) {
  Copy-Item -Path $vercelCfg -Destination $tmp -Recurse
  Write-Host "[مِرْداد] ربط مشروع Vercel موجود." -ForegroundColor Green
}

Push-Location $tmp
try {
  Write-Host "`n[مِرْداد] جار النشر على Vercel (أول مرة قد يطلب تسجيل الدخول)..." -ForegroundColor Cyan
  Write-Host "إذا طلب اختيار مشروع، اختر: Link to existing project → mirdad-review`n" -ForegroundColor Yellow
  # نستعمل نسخة 39 لتجنب خطأ الـ ByteString في v69
  npx --yes vercel@latest --prod
  if ($LASTEXITCODE -eq 0) {
    # انسخ .vercel الناتج للعودة بنفس الربط لاحقاً
    if (Test-Path ".vercel") {
      if (Test-Path $vercelCfg) { Remove-Item $vercelCfg -Recurse -Force }
      Copy-Item -Path ".vercel" -Destination $PSScriptRoot -Recurse
    }
    Write-Host "`n[مِرْداد] ✅ نُشرت النسخة بنجاح." -ForegroundColor Green
  } else {
    Write-Host "`n[مِرْداد] ❌ فشل النشر." -ForegroundColor Red
    exit 1
  }
} finally {
  Pop-Location
}
