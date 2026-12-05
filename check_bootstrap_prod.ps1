$wc = New-Object System.Net.WebClient
$wc.Headers.Add('User-Agent', 'Mozilla/5.0')
$js = $wc.DownloadString('https://scan2-print-v2.vercel.app/main-4HLANTAB.js')
$idx = $js.IndexOf('Bootstrapping application')
if ($idx -ge 0) {
    $snippet = $js.Substring($idx, [Math]::Min(200, $js.Length - $idx))
    Write-Host ("Found at index {0}:" -f $idx)
    Write-Host $snippet
} else {
    Write-Host "Bootstrapping NOT found in production"
}