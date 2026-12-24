# Technical Working Group agenda

Every other Monday, starting January 4, 2027, the [TWG Agenda][action] workflow opens a discussion
in the General category for that week's Thursday meeting. It lists each open pull request labelled
`TWG:Vote` with a summary Claude writes from the description and diff. When no pull request has the
label, the agenda says so. Issues with the label are not listed.

## Setup

The workflow needs an `ANTHROPIC_API_KEY` secret, in the repository or shared with it by the
organization. Create the key in the [Claude Console](https://platform.claude.com/).

## Preview or run it by hand

Run the workflow from `main` in the Actions tab. By default it only previews the agenda in the run
summary. Clear **Only preview the agenda** to open the discussion. A date in **Meeting date**
replaces the next Thursday.

If a scheduled run fails, no discussion was opened. Fix the cause and re-run it by that Thursday. A
run opens nothing when a recent discussion already has that meeting's title, so to rebuild an
agenda, delete or rename its discussion first.

The first meeting week, the label and the model are set in `utils/twg-agenda.mjs`. GitHub turns off
scheduled workflows after 60 days without activity in a public repository; the Actions tab shows a
button to turn it back on.

[action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/twg-agenda.yml
