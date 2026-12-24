# Technical Working Group agenda

Every other Monday, starting January 4, 2027, the [TWG Agenda][action] workflow opens a discussion
in the General category for that week's Thursday meeting. It lists the open pull requests and issues
labelled `TWG:Vote`. Claude summarizes each pull request from its description and diff.

## Setup

Summaries need an `ANTHROPIC_API_KEY` secret, in the repository or shared with it by the
organization. Create the key in the [Claude Console](https://platform.claude.com/). Without the
secret, the agenda is the same list with no summaries. With a key that Claude rejects, the run fails
and opens nothing, so that the key gets fixed or removed.

## Preview or run it by hand

Run the workflow from `main` in the Actions tab. By default it only previews the agenda in the run
summary. Clear **Only preview the agenda** to open the discussion. A date in **Meeting date**
replaces the next Thursday.

If a scheduled run fails, its log says whether a discussion could have been opened. Fix the cause
and re-run it by that Thursday. A run opens nothing when a recent discussion already has that
meeting's title, so to rebuild an agenda, delete or rename its discussion first.

The first meeting week, the label and the model are set in `utils/twg-agenda.mjs`. GitHub turns off
scheduled workflows after 60 days without activity in a public repository; the Actions tab shows a
button to turn it back on.

[action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/twg-agenda.yml
