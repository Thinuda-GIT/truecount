# truecount

An AI sorted your survey answers, reviews or comments. Check a few by hand and get the true shares.

**[Try it](https://thinuda-git.github.io/truecount/)**

![A result: praise is about 35 percent, not 47 percent](screenshot.png)

People now let AI put labels on thousands of texts, then report the count: "47% of our reviews are praise". But the AI makes mistakes, and they do not cancel out. If it reads polite complaints as praise, your report is wrong, and nothing tells you.

truecount fixes the count. You check about 100 rows, and it works out the true share of every label and how far off that can be.

## How it works

1. **Give it your table**, a CSV or Excel file with the texts and the AI's label.
2. **Check the rows it picks.** It shows you one text at a time and hides the AI's label, so the AI cannot sway you. Use the mouse or the number keys.
3. **Read the result.** You see the true shares with their ranges, how far you can trust each label, what the AI mixes up, and a paragraph for your report.

You can stop and carry on later. If people have already checked some rows, choose that column and you get the result at once.

Your file stays on your device. The page has no server and cannot send anything.

## Why this works

The AI's labels split your rows into groups. The size of each group is known exactly. Your checks show what each group is really made of. Put together, that gives the true share of every label.

Two things make it honest:

- **It is fair even when the AI is bad.** A bad AI only makes the range wider. It cannot push the answer to one side.
- **A good AI saves you work.** In the example, 100 checks tell you as much as 223 checks without the AI.

In statistics this is a stratified estimate, with stratified Wilson intervals (Yan and Su, 2010). Correcting a model with a small checked sample is also the idea behind [prediction-powered inference](https://arxiv.org/abs/2301.09633) (Angelopoulos and others, 2023).

## Can you trust the range?

The range should hold the true share about 95 times in 100. A simulation of 63 situations, from 400 to 20,000 rows, with 50 to 200 checks and AIs from poor to perfect, gave 96.5 in 100 on average and 92.7 in the worst case. The simpler formula from most textbooks dropped to 81. The tests repeat a shorter version of this on every change.

## Good to know

- The result is only as good as your own checks. If two people would disagree about a text, press "I cannot tell".
- Let truecount pick the rows. If you check only the rows you happen to notice, the result is not fair.
- It works for one label per row, with at most 20 kinds of label.

## Work on it

Open `index.html` in a browser. There is nothing to install or build. The maths is in `core.js`.

```
node --test
```

## License

[MIT](LICENSE)
