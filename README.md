# DungeonsAndPoop

## Running locally

```sh
npm install
cp .env.example .env   # add a GEMINI_API_KEY to play with the real Narrator
npm run dev
```

`NARRATOR=scripted` forces the fake Narrator, which spends no API quota. `GEMINI_MODEL` picks the model (default `gemini-flash-lite-latest`).
