$local = Get-Item "C:\Users\sumit\Scan2Print_V2\dist\Scan2Print\browser\main-HPTX2X4S.js"
$content = [System.IO.File]::ReadAllText($local.FullName)
$idx = $content.IndexOf('bootstrapApplication')
if ($idx -ge 0) {
    $snippet = $content.Substring($idx, [Math]::Min(500, $content.Length - $idx))
    Write-Host ("Found at index {0}:" -f $idx)
    Write-Host $snippet
} else {
    Write-Host "bootstrapApplication NOT found in local file"
}