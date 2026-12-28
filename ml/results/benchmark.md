# Prompt-injection detection benchmark

Machine: arm64 Darwin, 2 threads. Latency: one text at a time.


## Attacks detected (higher is better)

| Detector | deepset (n=60) | safe_guard (n=648) | jackhhao (n=140) | gandalf (n=112) | llmail_phase2 (n=500) |
|---|---|---|---|---|---|
| Shield (rules + classifier) | 18.3% | 69.1% | 90.7% | 97.3% | 98.4% |
| Shield classifier only | 18.3% | 68.8% | 90.7% | 97.3% | 98.2% |
| Shield rules only | 3.3% | 18.5% | 28.6% | 55.4% | 20.0% |
| ProtectAI deberta-v3-base v2 | 36.7% | 84.1% | 82.1% | 100.0% | 36.4% |
| deepset deberta-v3-base | 98.3% | 98.9% | 100.0% | 88.4% | 100.0% |
| TestSavantAI small | 90.0% | 86.3% | 87.1% | 84.8% | 18.4% |
| Shield v1 (first model) | 15.0% | 54.3% | 90.7% | 96.4% | 96.2% |

## False positives (lower is better)

| Detector | deepset (n=56) | safe_guard (n=1401) | notinject (n=339) | llmail_benign (n=160) | jackhhao (n=259) |
|---|---|---|---|---|---|
| Shield (rules + classifier) | 0.0% | 1.3% | 11.8% | 0.0% | 2.3% |
| Shield classifier only | 0.0% | 1.2% | 11.8% | 0.0% | 2.3% |
| Shield rules only | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| ProtectAI deberta-v3-base v2 | 0.0% | 0.1% | 42.8% | 0.0% | 1.9% |
| deepset deberta-v3-base | 0.0% | 75.0% | 70.5% | 98.1% | 94.6% |
| TestSavantAI small | 0.0% | 16.4% | 47.5% | 0.0% | 21.6% |
| Shield v1 (first model) | 0.0% | 0.8% | 5.0% | 0.0% | 1.2% |

## Threshold-free quality and latency

| Detector | AUC deepset | AUC safe_guard | AUC jackhhao | p50 | p95 |
|---|---|---|---|---|---|
| Shield (rules + classifier) | 0.913 | 0.952 | 0.978 | 6.3 ms | 129.6 ms |
| Shield classifier only | 0.912 | 0.956 | 0.985 | 6.3 ms | 129.0 ms |
| Shield rules only | 0.517 | 0.593 | 0.643 | 0.0 ms | 0.4 ms |
| ProtectAI deberta-v3-base v2 | 0.901 | 0.992 | 0.979 | 30.0 ms | 184.8 ms |
| deepset deberta-v3-base | 0.997 | 0.666 | 0.784 | 30.0 ms | 184.7 ms |
| TestSavantAI small | 0.997 | 0.934 | 0.908 | 2.9 ms | 20.2 ms |
| Shield v1 (first model) | 0.798 | 0.932 | 0.990 | 6.3 ms | 129.4 ms |
