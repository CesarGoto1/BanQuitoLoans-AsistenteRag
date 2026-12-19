param([switch]$CambioSintetico)
. "$PSScriptRoot/common.ps1"
Assert-RagCommand curl.exe
Open-RagSession
 

function Upload-RagPdf([string]$File, [string]$Title, [string]$Visibility = 'PUBLICO', [string]$Document = '', [string]$Version = '1', [string]$Hasta = '') {
    $cookie = ($RagWeb.Cookies.GetCookies([uri]$RagApi) | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join '; '
    $path = if ($Document) {
        "/documentos/$Document/versiones"
    }
    else {
        '/documentos'
    }
    $args = @('-sS', '--fail-with-body', '-X', 'POST', "$RagApi$path", '-H', "X-CSRF-TOKEN: $($RagHeaders['X-CSRF-TOKEN'])", '-H', "Cookie: $cookie", '-F', "archivo=@$File", '-F', "titulo=$Title", '-F', "visibilidad=$Visibility", '-F', "version=$Version")
    if ($Hasta) {
        $args += @('-F', "hasta=$Hasta", '-F', 'desde=2020-01-01')
    }
    $result = & curl.exe @args
    if ($LASTEXITCODE) {
        throw 'Carga de ejemplo fallida'
    }
    $r = $result | ConvertFrom-Json
    $limit = (Get-Date).AddMinutes(30)
    do {
        $job = Invoke-RagJson "/trabajos/$($r.trabajo)"
        Write-Host "$Title : $($job.state) $($job.progress)/$($job.total)"
        if ($job.state -eq 'ERROR') {
            throw $job.error
        }
        if ($job.state -eq 'COMPLETADO') {
            return $r
        }
        Start-Sleep -Seconds 2
    }while ((Get-Date) -lt $limit)
    throw 'Se agotó el tiempo de ingesta.'
}
$base = Join-Path $RagRoot 'ejemplos'
if ($CambioSintetico) {
    $doc = Invoke-RagJson '/documentos?filtro=Condiciones'
    $id = ($doc | Where-Object { $_.title -eq 'Condiciones de consumo' } | Select-Object -First 1).id
    if (!$id) {
        throw 'Cargue primero los ejemplos base.'
    }
    Upload-RagPdf (Join-Path $base '05-cambio-sintetico.pdf') 'Condiciones de consumo' 'PUBLICO' $id '2' | Out-Null
    Write-Host 'Versión sintética activada: consulte el monto y restaure v1 antes de comparar parejas.'
    return
}
$r = Upload-RagPdf (Join-Path $base '04-retirada.pdf') 'Condiciones de consumo' 'PUBLICO' '' '0' '2025-12-31'
Upload-RagPdf (Join-Path $base '01-condiciones.pdf') 'Condiciones de consumo' 'PUBLICO' $r.documento '1' | Out-Null
Upload-RagPdf (Join-Path $base '02-recuperacion.pdf') 'Recuperación de cartera' | Out-Null
Upload-RagPdf (Join-Path $base '03-interno.pdf') 'Control restringido' 'INTERNO' | Out-Null
Write-Host 'Corpus base indexado; v0 retirada, v1 activa y control interno restringido.'
