# Technical Working Group agenda

Every other Monday, starting January 4, 2027, the [TWG Agenda][action] workflow opens a discussion
in the General category for that week's Thursday meeting. It lists the open pull requests and issues
labelled `TWG:Vote`. Claude summarizes each pull request from its description and diff.

The Friday after each meeting, the same workflow opens an issue that mentions and assigns the people
in the `TWG_ASSETS_OWNERS` repository variable and asks for the notes, decisions, next steps,
recording and files. It links the agenda discussion.

## Setup

Summaries need an `ANTHROPIC_API_KEY` secret, in the repository or shared with it by the
organization. Create the key in the [Claude Console](https://platform.claude.com/). Without the
secret, the agenda is the same list with no summaries. With a key that Claude rejects, the run fails
and opens nothing, so that the key gets fixed or removed.

`TWG_ASSETS_OWNERS` is a repository variable with one or more GitHub logins, separated by commas.
When it is not set, `JSv4` is asked. Only people with access to the repository can be assigned.

## Preview or run it by hand

Run the workflow from `main` in the Actions tab and choose `agenda` or `assets`. By default it only
previews the text in the run summary. Clear **Only preview it** to open the discussion or issue. A
date in **Meeting date** replaces the next Thursday, or the last one for `assets`.

If a scheduled run fails, its log says whether anything could have been opened. Fix the cause and
re-run it: an agenda by that Thursday, a request for assets before the next agenda is due. A run
opens nothing when the meeting already has its discussion or issue, so to rebuild one, delete or
rename it first.

The first meeting week, the label and the model are set in `utils/twg-agenda.mjs`. GitHub turns off
scheduled workflows after 60 days without activity in a public repository; the Actions tab shows a
button to turn it back on.

[action]:
    https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/actions/workflows/twg-agenda.yml
