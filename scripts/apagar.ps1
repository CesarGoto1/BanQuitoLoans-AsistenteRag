param([switch]$SoloAplicacion)
. "$PSScriptRoot/common.ps1"
$runtime = Join-Path $RagRoot '.runtime'
foreach ($name in @('demo', 'api', 'worker', 'web')) {
    $record = Join-Path $runtime "$name.json"
    if (Test-Path -LiteralPath $record) {
        & python (Join-Path $PSScriptRoot 'detener_proceso.py') $record
        if ($LASTEXITCODE) {
            throw "No se pudo detener $name de forma verificada. No se tocaron otros procesos."
        }
    }
}
if (!$SoloAplicacion -and !(Test-Path (Join-Path $runtime 'pg-grupo-b/PG_VERSION'))) {
    Assert-RagCommand docker
    Push-Location $RagRoot
    try {
        docker compose --env-file .env stop
        if ($LASTEXITCODE) {
            throw 'No se pudo detener el proyecto Compose.' 
        }
    }
    finally {
        Pop-Location 
    }
}
Write-Host 'Aplicación detenida; datos y servicios nativos privados conservados.'
