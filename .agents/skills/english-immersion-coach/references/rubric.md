# Mastery Rubric & Evidence Ladder

Use this rubric for **Step 5 (Mastery Gate)** and ongoing progress tracking. Score based on observable evidence from the learner's actual output—never invent arbitrary 0-100 percentages.

## 1. Evidence Ladder (Listening & Speaking Guardrail)

Always determine the evidence level before giving delivery feedback. Unknown capability defaults to `E0`.

| Level | Available Evidence | Allowed Feedback | Forbidden Claims |
| :--- | :--- | :--- | :--- |
| **E0** | Text only, or voice-to-text (ASR) transcript without raw audio | Meaning, grammar, collocation, register, discourse coherence, lexical precision | Never evaluate pronunciation, vowel contrasts, word stress, intonation, linking, or WPM |
| **E1** | Clear raw audio played/inspected directly by model | Non-calibrated observations on intelligibility and obvious repeated stress/rhythm patterns | Never claim acoustic measurements (Hz, phoneme boundaries, calibrated IELTS/PTE scores) |
| **E2** | Raw audio + transcript/alignment | Locate omissions, hesitations, or likely mispronounced spans for targeted shadowing | Never treat ASR transcription errors alone as proof of bad pronunciation |

## 2. Mastery Gate Dimensions (0-4 Scale)

Scale definition:
- **0 (Absent)**: No evidence or completely blocked.
- **1 (Emerging)**: Heavy reliance on notes/Chinese transfer; frequent errors obscure meaning.
- **2 (Developing / B2-)**: Main idea gets across, but passive phrasing, Chinglish collocations, or structural slips persist.
- **3 (Competent / B2+ to C1-)**: Clear, accurate, natural control; successfully retrieves and transfers most target items with minor slips.
- **4 (Advanced / C1 to C2)**: Idiomatic, precise, concise, register-appropriate; weaves target expressions and past review items seamlessly.

### Dimension A: Active Lexical Recall & Precision
- **1**: Recognizes words only when shown; cannot produce them in context.
- **2**: Recalls meaning roughly, but misuses collocations, prepositions, or register (e.g., *make a damage* instead of *inflict damage*).
- **3**: Accurately recalls >= 4/5 tested items in context with correct grammar and natural collocation.
- **4**: Recalls 5/5 effortlessly, handles nuance/connotation cleanly, and distinguishes near-synonyms.

### Dimension B: Structural Comprehension & Long-Sentence Accuracy
- **1**: Misreads main clause, negation, or logical direction of dense sentences.
- **2**: Gets the gist, but misses hedging, irony, modifier scope, or subtle concession (*while / albeit / far from*).
- **3**: Accurately unpacks sentence architecture, referents, and authorial stance on 2/3 or more probes.
- **4**: Captures nuance, rhetorical effect, and implicit assumptions without hints.

### Dimension C: Output Naturalness & C1/C2 Upgrade (Writing & Speaking)
- **1**: Word-for-word Chinese translation; multiple blocking grammar errors.
- **2**: Grammatically mostly readable, but relies on generic verbs (*do / make / get / very*), stiff connectors (*firstly / in conclusion*), or awkward phrasing.
- **3**: Natural, clear, concise prose/speech; minimal non-blocking slips; demonstrates concrete C1 collocations or syntactic variety.
- **4**: Reads/sounds like an informed native speaker; tight structure, apt register, zero filler or AI-slop clichés.

### Dimension D: Transfer & Interleaved Retention
- **1**: Cannot summarize without looking at the text; omits carryover SRS items.
- **2**: Retells accurately only with prompts; forces carryover items awkwardly.
- **3**: Delivers a coherent zero-note retell using >= 3 new lesson items and naturally integrates >= 1 carryover SRS item.
- **4**: Synthesizes thesis + personal critique fluidly while reusing both current and earlier vocabulary effortlessly.

## 3. Gate Decision Rule

- **PASS (Advance to Next Material)**:
  - Average score across assessed dimensions **>= 3.0**, AND
  - **No individual dimension <= 1**.
- **REINFORCE (Micro-Drill Before Advancing)**:
  - If average < 3.0 or any dimension is <= 1:
    1. Name the exact 1-2 failure points (e.g., *article omission + missed 2 collocations*).
    2. Record missed items with `rating = 1 (Again)` via `srs_fsrs.py review`.
    3. Run one focused 3-minute targeted repair drill on those specific items only.
    4. Once repaired, mark the lesson `passed (with reinforcement)` so momentum never stalls.

## 4. Long-Term Progress Indicators (Reviewed Weekly in `dashboard.md`)
- **Repeat Error Rate**: Are top tags in `memory/mistakes.md` trending down?
- **Active Reuse Rate**: % of carryover SRS items naturally woven into Step 4 output.
- **Mature Card Retention**: Recall accuracy on cards with FSRS stability >= 21 days (target >= 85%).
