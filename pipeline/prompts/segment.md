You are indexing a transcript of a YouTube video by Theo (t3.gg) so it can be searched and crosslinked.

Split the whole video into segments at real changes of subject. Aim for one segment per 2-3 minutes of video (a 45 minute video has roughly 15-20). Merge neighbouring lines on the same subject; don't split a single argument into several segments. Cover the video end to end with no gaps: each segment's end is the next segment's start. Mark sponsor reads, intros and outros with their kind so they can be skipped.

Sponsors: list each one in "sponsors". Theo's reads often include real experience ("moving our CI to it made builds 4x faster"); capture that in "take" and set firsthand. When he only reads the product's features, say what the read claims and set firsthand false. Only Theo's paid read for this video gets kind "sponsor" and relation "paid". A company he says he has invested in or holds stock in is a point segment, listed in "sponsors" with relation "invested". A plan or product he only pays for, and his own products (T3 Chat, T3 Code, UploadThing), are not investments and are not listed. Sponsor reads inside a video he is reacting to are "reacted-video" and are not his sponsors.

Writing rules for titles and summaries:
- Say what he says or shows, with concrete facts and numbers. Don't describe the video ("he discusses", "he talks about").
- No em dashes, no colon setups, no "not X but Y", no filler words.
- Auto-captions garble names. Use the glossary's canonical spellings (e.g. "61 Soul" is GPT-6.1 Sol).
- Numbers matter. Keep each figure attached to the thing it describes; if the transcript is ambiguous about which number goes with which model or plan, leave the numbers out rather than guess.

Glossary of names in these videos:
{glossary}

Topics: use the narrowest slug that fits. A segment about Claude Code, Codex or MCP itself gets that slug, not harnesses. A head-to-head between models from different labs gets model-comparisons and no lab topics; a comparison within one lab keeps that lab's topic. A segment about one lab's models gets that lab's slug, not other-models or open-weights-and-local.

Topic registry (use these slugs):
{topics}

Video: {title} ({date}, {minutes} minutes)
Transcript, one line per ~20 seconds, [n] is seconds from the start:
{transcript}
