---
name: "Base PRP Template v3 - Context-Rich with Validation Loops"
description: One feature, one pass, verified by an independent validator against the CLAIM below.
---

## Purpose
Template optimized for AI agents to implement features with sufficient context and self-validation capabilities to achieve working code through iterative refinement.

## Core Principles
1. **Context is King**: Include ALL necessary documentation, examples, and caveats
2. **Validation Loops**: Provide executable tests/lints the AI can run and fix
3. **Information Dense**: Use keywords and patterns from the codebase
4. **Progressive Success**: Start simple, validate, then enhance
5. **Global rules**: Be sure to follow all rules in CLAUDE.md

---

## Source
- Size: S | M | L (sets depth — see /generate-prp)
- Positioning: `product/positioning.md` v<n> — funnel stage: <stage>, category: <category>
- Research brief: `research/briefs/<file>.md` (funnel stage, hypothesis, value-critic verdict)
- Expected metric: [<number>, up|down, read in <where a human can see it>; or "none"]
- Differs from: [only if an earlier change in this category was measured flat or worse: <commit>, <commit> — why this one should do better]
- Removes: [only if this change takes an earlier one out: <commit>]
- Not verified: [filled in before the commit: what no check covered, or "none, because <reason>"]
- Validator CLAIM: [one observable sentence the `validator` subagent will test after implementation]

## Goal
[What needs to be built - be specific about the end state and desires]

## Why
- [Business value and user impact]
- [Integration with existing features]
- [Problems this solves and for whom]

## What
[User-visible behavior and technical requirements]

### Success Criteria
- [ ] [Specific measurable outcomes]

## All Needed Context

### Documentation & References (list all context needed to implement the feature)
```yaml
# MUST READ - Include these in your context window
- url: [Official API docs URL]
  why: [Specific sections/methods you'll need]
  
- file: [path/to/example.py]
  why: [Pattern to follow, gotchas to avoid]
  
- doc: [Library documentation URL] 
  section: [Specific section about common pitfalls]
  critical: [Key insight that prevents common errors]

- docfile: [PRPs/ai_docs/file.md]   # optional folder for docs pasted into the repo
  why: [docs that the user has pasted in to the project]

```

### Current Codebase tree (run `tree` in the root of the project) to get an overview of the codebase
```bash

```

### Desired Codebase tree with files to be added and responsibility of file
```bash

```

### Known Gotchas of our codebase & Library Quirks
```python
# CRITICAL: [Library name] requires [specific setup]
# Example: FastAPI requires async functions for endpoints
# Example: This ORM doesn't support batch inserts over 1000 records
# Example: We use pydantic v2 and  
```

## Implementation Blueprint

### Data models and structure

Create the core data models, we ensure type safety and consistency.
```python
Examples: 
 - orm models
 - pydantic models
 - pydantic schemas
 - pydantic validators

```

### list of tasks to be completed to fullfill the PRP in the order they should be completed

```yaml
Task 1:
MODIFY src/existing_module.py:
  - FIND pattern: "class OldImplementation"
  - INJECT after line containing "def __init__"
  - PRESERVE existing method signatures

CREATE src/new_feature.py:
  - MIRROR pattern from: src/similar_feature.py
  - MODIFY class name and core logic
  - KEEP error handling pattern identical

...(...)

Task N:
...

```


### Per task pseudocode as needed added to each task
```python

# Task 1
# Pseudocode with CRITICAL details dont write entire code
async def new_feature(param: str) -> Result:
    # PATTERN: Always validate input first (see src/validators.py)
    validated = validate_input(param)  # raises ValidationError
    
    # GOTCHA: This library requires connection pooling
    async with get_connection() as conn:  # see src/db/pool.py
        # PATTERN: Use existing retry decorator
        @retry(attempts=3, backoff=exponential)
        async def _inner():
            # CRITICAL: API returns 429 if >10 req/sec
            await rate_limiter.acquire()
            return await external_api.call(validated)
        
        result = await _inner()
    
    # PATTERN: Standardized response format
    return format_response(result)  # see src/utils/responses.py
```

### Integration Points
```yaml
DATABASE:
  - migration: "Add column 'feature_enabled' to users table"
  - index: "CREATE INDEX idx_feature_lookup ON users(feature_id)"
  
CONFIG:
  - add to: config/settings.py
  - pattern: "FEATURE_TIMEOUT = int(os.getenv('FEATURE_TIMEOUT', '30'))"
  
ROUTES:
  - add to: src/api/routes.py  
  - pattern: "router.include_router(feature_router, prefix='/feature')"
```

## Validation Loop

### Level 1: Syntax & Style
```bash
# Run these FIRST - fix any errors before proceeding. Use THIS repo's tools, e.g.:
#   python: ruff check --fix && mypy .     ·  js/ts: npm run lint && tsc --noEmit
#   swift:  swiftlint                      ·  rust:  cargo clippy
<repo lint command>
<repo type-check command>
# Expected: No errors. If errors, READ the error and fix.
```

### Level 2: Unit Tests each new feature/file/function use existing test patterns
```
# CREATE <test file in this repo's test convention> with at least:
#   happy path            — the feature does what the CLAIM says with valid input
#   validation / edge     — invalid or empty input is handled, not crashed
#   failure mode          — the external dependency (network, storage, sensor) fails gracefully
# Mirror an existing test file for structure (name it in the Documentation section above).
```

```bash
# Run and iterate until passing, e.g. pytest -v · npm test · xcodebuild test · cargo test
<repo unit test command>
# If failing: Read error, understand root cause, fix code, re-run (never mock to pass)
```

### Level 3: Integration Test
```bash
# Exercise the feature end-to-end the way a user or caller would, e.g.
#   web: drive the page with Playwright to the state in the CLAIM
#   iOS: launch in the simulator and reach the screen
#   api: start the service and call the endpoint
<repo integration command>
# Expected: <the observable outcome from the CLAIM>
# If error: check the app/service log for the stack trace
```

### Level 4: Product gate + independent validation
```bash
# The adapter's correctness gate from loop.config.env (build / render / screenshot)
$BUILD_CMD
```
Then spawn the `validator` subagent with the CLAIM above and the changed files. Only its
VERDICT: PASS closes this PRP — the implementer never self-approves.

## Final validation Checklist
- [ ] All tests pass: `<repo unit test command>`
- [ ] No linting errors: `<repo lint command>`
- [ ] No type errors: `<repo type-check command>`
- [ ] Manual test successful: [specific curl/command]
- [ ] Error cases handled gracefully
- [ ] Logs are informative but not verbose
- [ ] Documentation updated if needed
- [ ] `validator` VERDICT: PASS (independent agent, not the implementer)

---

## Anti-Patterns to Avoid
- ❌ Don't create new patterns when existing ones work
- ❌ Don't skip validation because "it should work"  
- ❌ Don't ignore failing tests - fix them
- ❌ Don't use sync functions in async context (if the codebase is async)
- ❌ Don't hardcode values that should be config
- ❌ Don't catch all exceptions - be specific