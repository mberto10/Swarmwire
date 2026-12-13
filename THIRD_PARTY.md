# Credits and licenses

The [MIT license](LICENSE) covers the original Swarmwire library and documentation. Third-party material retains its own terms. The [video project](video/README.md) is a separate, private npm package.

## Background data

The coding sessions are from [Nebius, SWE-agent-trajectories](https://huggingface.co/datasets/nebius/SWE-agent-trajectories), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [dataset card](https://huggingface.co/datasets/nebius/SWE-agent-trajectories/blob/main/README.md) also points to repository-specific licenses and the [Llama 3.1 Community License](https://www.llama.com/llama3_1/license/). The selected traces identify the generating model as `swe-agent-llama-70b`. This project evaluates recorded activity. It distributes no model weights.

[The importer](experiments/build-record.ts) selects public trajectories, omits system messages, assigns agent IDs, trims long steps and interleaves them in pairs. The [bundled 394K sample](experiments/dream/record.json) contains the first 1,333 steps of the 48-agent record, with entry numbers and checkpoints. Larger raw records are built locally. The [review benchmark](experiments/replay/README.md) splits some text from commands and mixes in authored scenarios, focuses, sign-offs and timestamps. Its macOS release story is fictional. Results, summaries and replays are modified materials.

The repositories below correspond to the eight tasks in the bundled sample. Links pin the base revisions recorded in [Nebius, SWE-bench-extra](https://huggingface.co/datasets/nebius/SWE-bench-extra). The license texts and associated notice are included with the sample. The CloudFormation project's root and source license files are identical.

| Project at source revision | Task | License | Original notices |
| --- | ---: | --- | --- |
| [AnalogJ/lexicon](https://github.com/AnalogJ/lexicon/tree/27106bded0bfa8d44ffe3f449ca2e4871588be0f) | 336 | MIT | [LICENSE](docs/licenses/lexicon/LICENSE) |
| [aws-cloudformation/cloudformation-cli-python-plugin](https://github.com/aws-cloudformation/cloudformation-cli-python-plugin/tree/1866ad7cd1b3c000cf9ce07ee90421a8788dc766) | 236 | Apache-2.0 | [LICENSE](docs/licenses/cloudformation-cli-python-plugin/LICENSE) · [NOTICE](docs/licenses/cloudformation-cli-python-plugin/NOTICE) |
| [benjamincorcoran/sasdocs](https://github.com/benjamincorcoran/sasdocs/tree/a272abbed1f04bcdc7aa680dabf24462074c3acd) | 41 | MIT | [LICENSE](docs/licenses/sasdocs/LICENSE) |
| [iterative/dvc](https://github.com/iterative/dvc/tree/9e590edb706e15ba99d1596d45dbf0d23a0474a1) | 7205 | Apache-2.0 | [LICENSE](docs/licenses/dvc/LICENSE) |
| [peterbe/premailer](https://github.com/peterbe/premailer/tree/350af2440ccc9598d01841d1a22a8e5236da85a1) | 218 | BSD-3-Clause | [LICENSE](docs/licenses/premailer/LICENSE) |
| [reata/sqllineage](https://github.com/reata/sqllineage/tree/b613ec49de0b613cfaa74b37282f410659dcbc06) | 17 | MIT | [LICENSE](docs/licenses/sqllineage/LICENSE) |
| [robotpy/robotpy-cppheaderparser](https://github.com/robotpy/robotpy-cppheaderparser/tree/4ff8ab258b134725a3469926d264252a6c977dfc) | 28 | BSD-3-Clause | [LICENSE.txt](docs/licenses/robotpy-cppheaderparser/LICENSE.txt) |
| [andialbrecht/sqlparse](https://github.com/andialbrecht/sqlparse/tree/488505f6c448e7eb0e4a1915bdc5b6130d44a68a) | 445 | BSD-3-Clause | [LICENSE](docs/licenses/sqlparse/LICENSE) |

## Code and tooling

- The library uses the [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) and [Zod](https://github.com/colinhacks/zod), both MIT licensed.
- Development uses [TypeScript](https://github.com/microsoft/TypeScript), [tsx](https://github.com/privatenumber/tsx) and [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped). The [library lockfile](package-lock.json) and [video lockfile](video/package-lock.json) record the packages, versions and license metadata.
- [SubQ Savant and Snap](https://subq.ai/) performed the model work in the review benchmark. The separate [incident exercise](demo/README.md) used Anthropic Claude Sonnet agents.

## Swarmwire videos

- The [architecture walkthrough](video/README.md) and [one-minute film](video/one-minute.md) use [React](https://github.com/facebook/react) and [Remotion](https://www.remotion.dev/docs/license). Check [Remotion license eligibility](https://www.remotion.dev/docs/license/faq) before rendering for an organization.
- Synthetic English narration uses [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), [the ONNX conversion](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) and [Kokoro.js](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) with the `af_heart` voice. Both model cards list Apache-2.0. Only rendered speech is included.
- The walkthrough uses narration alone. The one-minute film also uses the original synthesized Swarmwire score with [stereo accents](video/scripts/persistent-accents.py). Both videos use system fonts. No font files or stock recordings are bundled.
