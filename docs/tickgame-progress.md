# Report progress from a TickGame HTML5 game

Existing games automatically record opens and approximate foreground time. Games can also report progress from inside their iframe when a stage, score or completion state changes.

```js
window.parent.postMessage({
  type: 'tickgame:progress',
  progressPercent: 75,
  currentStage: 'Chapter 3',
  score: 240,
  status: 'in_progress',
  details: { remainingLives: 2 },
}, '*');
```

Only send progress to the trusted TickGame parent when deploying outside a local preview. The production target origin is `https://tickgame.tickminder.com`. TickGame checks the sending iframe and origin. Game-reported values come from browser code and should not be used as verified grades.

The fields after `type` are optional. Send an integer percentage between 0 and 100, an integer score between −1,000,000 and 1,000,000, and a stage label no longer than 100 characters. Use `status: 'completed'` when the player completes the game. Details must be a JSON object no larger than 2,048 characters. Avoid including names, email addresses or other personal data in game-reported metadata.
