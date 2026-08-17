\# DAMAN POS — Runtime Context



\## Current Stable Baseline



Current stable baseline:



```text

PLATFORM\_INTELLIGENCE\_STABLE\_2

```



Known stable commit:



```text

addbe97a

```



Current known HEAD after approved dev-assistant work:



```text

296157a8

```



Do not assume the repository is clean. Always inspect before work.



\---



\## Mandatory First Step



Before any task, run read-only inspection:



```bash

git status

git log -5 --oneline

git tag --points-at HEAD

git diff --stat PLATFORM\_INTELLIGENCE\_STABLE\_2..HEAD

```



Return:



```text

Problem

Root Cause

Files Impacted

Risk

Fix Plan

```



Do not modify files before approval.



\---



\## Hard Rules



\* No migrations unless explicitly requested.

\* No destructive git operations.

\* No automatic commits.

\* No automatic refactors.

\* No broad cleanup during feature work.

\* Show impacted files before changes.

\* Show diff before commit.

\* Run validation after modifications:



&#x20; \* `npm.cmd run build:server`

&#x20; \* `npm.cmd run build:ui`

&#x20; \* `npm.cmd run build:electron`



\---



\## Protected Areas



Do not touch these without explicit approval:



\* `app/server/db/migrations`

\* financial ledger

\* journal/posting logic

\* runtime databases

\* production data

\* compatibility persistence

\* assistant business-action execution gates



\---



\## Project Facts



DAMAN POS is an offline-first Windows desktop POS/ERP system.



Stack:



\* Electron

\* React

\* TypeScript

\* SQLite

\* Zustand

\* TanStack Query

\* Zod

\* RTL Arabic UI



Known scale:



\* 167 server service files

\* around 40 UI modules

\* 111 SQL migrations

\* large IPC contract surface in `app/shared/types/ipc.ts`



\---



\## Current Risk Priorities



Do not waste time on cosmetic refactors before these are validated:



1\. Runtime validation

2\. Assistant Command Center smoke test

3\. WhatsApp Center smoke test

4\. Compatibility Studio smoke test

5\. POS execution flow discovery and stabilization



`app/shared/types/ipc.ts` is large and should be decomposed later, but it is not the current operational priority unless the current task directly touches IPC contracts.



\---



\## POS Rebuild Direction



The POS rebuild must not be a UI-only patch.



Target direction:



\* one clear POS state

\* one cart service

\* one execution engine

\* unified execution channel abstraction for:



&#x20; \* Cash

&#x20; \* Wallet

&#x20; \* Bank

&#x20; \* Card terminals

&#x20; \* Machine services



The POS screen must have only three main user flows:



1\. Product Selection

2\. Cart

3\. Checkout



Anything else must move to a side sheet, not the main selling stage.



\---



\## POS Work Rules



Before modifying POS, inspect only POS-related areas:



```bash

find app/ui/modules/pos -type f

find app/server -type f | grep -Ei "pos|sale|cart|checkout|payment|operation|terminal|machine"

find app/shared -type f | grep -Ei "pos|sale|cart|checkout|payment|operation|terminal|machine"

```



Report:



```text

Problem

Root Cause

Files Impacted

Risk

Fix Plan

```



Wait for approval.



Do not touch migrations.

Do not touch ledger.

Do not rewrite checkout blindly.

Do not remove legacy POS paths until replacement is proven.

Prefer strangler architecture over big-bang rewrite.



