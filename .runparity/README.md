# ClipSync integrity checks

Run the following from the repository root with Node 24 and Python 3.10+.
Use a fresh report directory and output path for each check.

    mkdir rp-reports
    node --experimental-strip-types --test --test-reporter=junit --test-reporter-destination=rp-reports/results.xml tests/*.test.mjs
    python .runparity/monitor.py check rp-reports
    node .runparity/review.mjs
    python .runparity/verify_ai.py

The gate exits 1 on missing, skipped or failing tests and 2 for invalid inputs.
Review intentional additions by running python .runparity/monitor.py capture rp-reports --baseline proposed.json.
Inspect the differences and review before replacing baseline.json. Pull requests use
the target branch baseline. A proposed removal needs approval before retiring a test.

The advisory step downloads three digest-checked files from runparity.vercel.app
(34 MB) and runs MiniLM on the runner. The synthetic self-check runs separately
from report publication. GitHub readers can see result names and review summaries.
No clipboard contents, source or test data are uploaded to RunParity.

Local AI is the default. To request a second opinion on a flagged JSON file,
set RUNPARITY_PROVIDER=openai, RUNPARITY_MODEL to your API model ID, and
RUNPARITY_OPENAI_KEY in your private shell. For an OpenAI-compatible service,
use RUNPARITY_PROVIDER=compatible, RUNPARITY_BASE_URL including /v1 and
RUNPARITY_COMPATIBLE_KEY. Only loopback endpoints may omit the key. Run
node .runparity/review.mjs path/to/result.json. The provider receives aggregate
counts and fixed labels. API charges can apply. Keep secrets out of Git.
[Provider guide](https://runparity.vercel.app/docs.html#providers).
