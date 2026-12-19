param([ValidateSet('frio', 'cargado', 'no disponible')][string]$Modo = 'no disponible')
. "$PSScriptRoot/common.ps1"
Open-RagSession
$reports = Join-Path $RagRoot 'reports'
New-Item -ItemType Directory -Force $reports | Out-Null
$cases = Get-Content (Join-Path $RagRoot 'ejemplos/preguntas.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$mapping = Join-Path $RagRoot 'ejemplos/relevantes.local.json'
$known = @{}
if (Test-Path $mapping) {
    $map = Get-Content $mapping -Raw | ConvertFrom-Json
    foreach ($prop in $map.psobject.Properties) {
        $known[$prop.Name] = $prop.Value
    }
}
$results = foreach ($case in $cases) {
    $r = Invoke-RagJson '/evaluaciones' 'POST' @{
        id         = $case.id
        pregunta   = $case.pregunta
        rechazo    = $case.rechazo
        relevantes = @($known[$case.id] | Where-Object { $_ })
        modo       = $Modo
    }
    $r.reporte | Add-Member -NotePropertyName hardware_windows -NotePropertyValue @{
        cpu = (Get-CimInstance Win32_Processor).Name
        ram = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
        gpu = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM)
    } -PassThru
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$results | ConvertTo-Json -Depth 40 | Set-Content (Join-Path $reports "$stamp.json") -Encoding UTF8
$results | Select-Object caso, modelo, modo, embedding_ms, busqueda_ms, primer_token_ms, total_ms, tokens_s, recall_5, primer_relevante, rechazo_correcto, fidelidad_manual, relevancia_manual | Export-Csv (Join-Path $reports "$stamp.csv") -NoTypeInformation -Encoding UTF8
Write-Host "Informes guardados en $reports. Recall requiere IDs relevantes anotados por un analista; no se infieren de coincidencias de palabras."
