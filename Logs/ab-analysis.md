# A/B analysis — agy --print (model gemini-4-hydrogen-high)

## Task: log

| Rep | Order | A prompt | B prompt | Δ prompt | A peak | B peak | Δ peak | A out | B out | A steps | B steps | correct A/B |
|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| 1 | B→A | 130,438 | 86,814 | -33.4% | 37,499 | 22,903 | -38.9% | 439 | 823 | 4 | 4 | true/true |
| 2 | A→B | 60,304 | 92,638 | 53.6% | 21,159 | 25,230 | 19.2% | 627 | 1,064 | 3 | 4 | true/true |
| 3 | B→A | 130,534 | 86,773 | -33.5% | 37,538 | 22,995 | -38.7% | 529 | 882 | 4 | 4 | true/true |

- A: n=3; prompt mean 107,092, median 130,438; peak mean 32,065, median 37,499; output mean 532; steps mean 3.67; correct 3/3; duration mean 21.5s
- B: n=3; prompt mean 88,742, median 86,814; peak mean 23,709, median 22,995; output mean 923; steps mean 4.00; correct 3/3; duration mean 21.8s

## Task: code

| Rep | Order | A prompt | B prompt | Δ prompt | A peak | B peak | Δ peak | A out | B out | A steps | B steps | correct A/B |
|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| 1 | A→B | 96,870 | 87,446 | -9.7% | 50,219 | 23,995 | -52.2% | 953 | 1,275 | 3 | 4 | true/true |
| 2 | B→A | 96,815 | 63,451 | -34.5% | 50,168 | 21,966 | -56.2% | 892 | 1,327 | 3 | 3 | true/true |
| 3 | A→B | 96,866 | 92,241 | -4.8% | 50,231 | 25,258 | -49.7% | 911 | 1,498 | 3 | 4 | true/true |

- A: n=3; prompt mean 96,850, median 96,866; peak mean 50,206, median 50,219; output mean 919; steps mean 3.00; correct 3/3; duration mean 14.2s
- B: n=3; prompt mean 81,046, median 87,446; peak mean 23,740, median 23,995; output mean 1,367; steps mean 3.67; correct 3/3; duration mean 28.8s

## Combined

- prompt mean: A 101,971 vs B 84,894 → -16.7%
- prompt median: A 96,868 vs B 87,130 → -10.1%
- pair Δ prompt: -33.4%, 53.6%, -33.5%, -9.7%, -34.5%, -4.8%; median -21.6%
- peak mean: A 41,136 vs B 23,725 → -42.3%
- peak median: A 43,853 vs B 23,495 → -46.4%
- output sum: A 4,351 vs B 6,869 → 57.9%
- total_tokens (input+output, excl cache): A mean 43,910 vs B mean 28,814 → -34.4%
- correct: A 6/6, B 6/6
- duration mean: A 17.9s vs B 25.3s
