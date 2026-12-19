. "$PSScriptRoot/common.ps1"
Open-RagSession
$catalog = @(Invoke-RagJson '/documentos')
$sources = @{}
foreach ($name in @{
        '01-condiciones'  = 'Condiciones de consumo'
        '02-recuperacion' = 'Recuperación de cartera'
    }.GetEnumerator()) {
    $doc = $catalog | Where-Object { $_.title -eq $name.Value } | Select-Object -First 1
    if (!$doc) {
        throw "Falta el documento base $($name.Value). Cargue los ejemplos primero."
    }
    $sources[$name.Key] = @(Invoke-RagJson "/documentos/$($doc.id)/fragmentos")
}
$questions = Get-Content (Join-Path $RagRoot 'ejemplos/preguntas.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$map = @{}
foreach ($case in $questions) {
    $ids = @()
    foreach ($expected in $case.fuentes) {
        $parts = $expected.Split(':')
        $physical = [int]$parts[1]
        $fragments = @($sources[$parts[0]] | Where-Object { $_.page_start -le $physical -and $_.page_end -ge $physical })
        if (!$fragments.Count) {
            throw "No se encontraron fragmentos para $expected"
        }
        $ids += @($fragments | ForEach-Object { $_.id })
    }
    $map[$case.id] = @($ids | Select-Object -Unique)
}
$map | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $RagRoot 'ejemplos/relevantes.local.json') -Encoding UTF8
Write-Host 'IDs anotados por documento y página del corpus base. Revise el mapeo antes de medir Recall@5; regenérelo si cambia la versión activa.'
