#Requires -Version 7.3
param(
    [string]$Platform = "$env:ANDROID_SDK_ROOT\platforms\android-36\android.jar",
    [string]$Tools = "$env:ANDROID_SDK_ROOT\build-tools\36.0.0",
    [string]$SigningDir = "$HOME\.jz-wall-signing",
    [string]$Out = "$PSScriptRoot\..\dist\jz-pulse.apk"
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$build = Join-Path $PSScriptRoot ("build\" + [guid]::NewGuid().ToString("N"))
$bin = Join-Path $env:JAVA_HOME 'bin'
$store = Join-Path $SigningDir 'jzpulse.p12'
foreach ($file in $Platform, "$Tools\aapt2.exe", "$Tools\lib\d8.jar", "$Tools\lib\apksigner.jar", "$Tools\zipalign.exe", "$bin\javac.exe", $store, "$SigningDir\jzpulse.dpapi") {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
}
foreach ($sub in 'gen','classes','dex') {
    New-Item -ItemType Directory -Force -Path "$build\$sub" | Out-Null
}
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
& "$Tools\aapt2.exe" compile --dir "$PSScriptRoot\res" -o "$build\res.zip"
& "$Tools\aapt2.exe" link -o "$build\app.apk" -I $Platform --manifest "$PSScriptRoot\AndroidManifest.xml" --java "$build\gen" "$build\res.zip"
$sources = (Get-ChildItem "$PSScriptRoot\src","$build\gen" -Recurse -Filter '*.java').FullName
& "$bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath $Platform -d "$build\classes" $sources
& "$bin\jar.exe" cf "$build\classes.jar" -C "$build\classes" .
& "$bin\java.exe" -cp "$Tools\lib\d8.jar" com.android.tools.r8.D8 --lib $Platform --min-api 24 --output "$build\dex" "$build\classes.jar"
& "$bin\jar.exe" uf "$build\app.apk" -C "$build\dex" classes.dex
& "$Tools\zipalign.exe" -f 4 "$build\app.apk" "$build\aligned.apk"
$pass = Get-Content -Raw -LiteralPath "$SigningDir\jzpulse.dpapi" | ConvertTo-SecureString
try {
    $env:JZ_SIGN_PASS = [Net.NetworkCredential]::new('', $pass).Password
    & "$bin\java.exe" -jar "$Tools\lib\apksigner.jar" sign --ks $store --ks-key-alias jzpulse --ks-pass env:JZ_SIGN_PASS --key-pass env:JZ_SIGN_PASS --v4-signing-enabled false --out "$build\signed.apk" "$build\aligned.apk"
} finally {
    Remove-Item Env:JZ_SIGN_PASS -ErrorAction SilentlyContinue
    $pass.Dispose()
}
& "$Tools\zipalign.exe" -c 4 "$build\signed.apk"
& "$bin\java.exe" -jar "$Tools\lib\apksigner.jar" verify --verbose --print-certs "$build\signed.apk"
Copy-Item -LiteralPath "$build\signed.apk" -Destination $Out -Force
Get-FileHash $Out
