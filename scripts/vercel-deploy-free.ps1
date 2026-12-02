# Deploy gratuito na conta ja autenticada pela CLI (sem token antigo).
# Uso: powershell -ExecutionPolicy Bypass -File scripts/vercel-deploy-free.ps1
$ErrorActionPreference = "Continue"
Remove-Item Env:VERCEL_TOKEN -ErrorAction SilentlyContinue

$root = (Get-Location).Path
$values = @{}
foreach ($line in (Get-Content (Join-Path $root "keys.txt"))) {
  if ($line -match '^([A-Z0-9_]+)=(.*)$' -and $Matches[2].Trim()) { $values[$Matches[1]] = $Matches[2] }
}

$names = @(
  "APP_URL", "APP_SECRET", "DATABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_STORAGE_BUCKET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "GROQ_API_KEY", "GROQ_TRANSCRIBE_MODEL", "GROQ_CHAT_MODEL", "GROQ_BASE_URL",
  "TRANSCRIPTION_PROVIDER", "TRANSLATION_PROVIDER", "AUTOFOCUS_PROVIDER",
  "PAYMENT_MODE", "PAYMENT_REFERENCE_ENABLED", "PAYMENT_EXPRESS_ENABLED",
  "PAYMENT_TRANSFER_IBAN", "PAYMENT_TRANSFER_BANK", "PAYMENT_TRANSFER_ACCOUNT_NAME",
  "PAYMENT_TEST_CONFIRM_TOKEN", "PAYMENT_WEBHOOK_SECRET", "METRICS_TOKEN",
  "SMTP_URL", "MAIL_FROM", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI",
  "KURSINHA_WEBHOOK_SECRET", "KURSINHA_PRODUCTS", "WORKER_API_TOKEN",
  "MAX_UPLOAD_MB", "WATERMARK_FONT_PATH"
)

foreach ($name in $names) {
  $value = if ($values.ContainsKey($name)) { $values[$name] } else { "" }
  if (-not $value) {
    switch ($name) {
      "APP_URL" { $value = "https://lubacortes.vercel.app" }
      "MAX_UPLOAD_MB" { $value = "500" }
      "WATERMARK_FONT_PATH" { $value = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf" }
      "PAYMENT_MODE" { $value = "test" }
      "TRANSCRIPTION_PROVIDER" { $value = "groq" }
      "TRANSLATION_PROVIDER" { $value = "groq" }
      default { continue }
    }
  }
  $value | & vercel.cmd env add $name production --force 2>$null | Out-Null
  Write-Output ("variavel " + $name + " configurada")
}

& vercel.cmd --prod --yes
