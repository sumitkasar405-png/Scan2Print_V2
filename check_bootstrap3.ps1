$wc = New-Object System.Net.WebClient
$wc.Headers.Add('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15')
$js = $wc.DownloadString('https://scan2-print-v2.vercel.app/main-4HLANTAB.js')
$idx = $js.IndexOf('bootstrapApplication')
if ($idx -ge 0) {
    $snippet = $js.Substring($idx, [Math]::Min(500, $js.Length - $idx))
    Write-Host ("Found at index {0}:" -f $idx)
    Write-Host $snippet
} else {
    Write-Host "bootstrapApplication NOT found in main.js"
}