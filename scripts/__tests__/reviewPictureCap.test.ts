import { describe, expect, it } from 'vitest';
import { REVIEW_CAP_START, REVIEW_LIVE_PREVIEW_ORIGIN, REVIEW_PICTURE_CAP, reviewPageProblem, reviewPictureCount, reviewPictureProblem, withoutHtmlComments } from '../reviewPictureCap';

const img = (n: number) => Array.from({ length: n }, (_, i) => `<img src="shot-${i}.png" alt="">`).join('\n');

describe('review page picture cap (CIV-4965)', () => {
  it('passes today plus the deciding picture', () => {
    expect(REVIEW_PICTURE_CAP).toBe(2);
    expect(reviewPictureProblem(`<main>${img(2)}</main>`)).toBeNull();
  });

  it('fails a third picture', () => {
    expect(reviewPictureProblem(`<main>${img(3)}</main>`)).toMatch(/3 pictures/);
    // CIV-5104 (CIV-6027 recheck): the message points to the live preview on 5182, Ryan's one local server.
    expect(REVIEW_LIVE_PREVIEW_ORIGIN).toBe('http://127.0.0.1:5182');
    expect(reviewPictureProblem(`<main>${img(3)}</main>`)).toContain(`live preview on 5182 instead (${REVIEW_LIVE_PREVIEW_ORIGIN}/`);
  });

  it('counts videos and CSS images, and a <picture> with its <img> once', () => {
    expect(reviewPictureCount('<video src="a.mp4"></video><div style="background:url(b.png)"></div><picture><source srcset="c.webp"><img src="c.png"></picture>')).toBe(3);
  });

  it('takes out each whole comment and leaves an unclosed one as written', () => {
    expect(withoutHtmlComments('a<!-- x -->b<!--\ny <!-- z -->c')).toBe('abc');
    expect(withoutHtmlComments('a<!---->b<!-- open')).toBe('ab<!-- open');
    expect(withoutHtmlComments('no comments')).toBe('no comments');
  });

  it('ignores pictures inside HTML comments (the template checklist)', () => {
    expect(reviewPictureCount(`<!-- ${img(5)} -->${img(1)}`)).toBe(1);
  });

  it('lets more through only with Ryan\'s quoted ask on the page', () => {
    expect(reviewPictureProblem(`${img(4)}<p>Ryan asked for more: "show me every stop"</p>`)).toBeNull();
    expect(reviewPictureProblem(`${img(4)}<p>Ryan asked for more:</p>`)).toMatch(/4 pictures/);
  });

  // CIV-5104: CIV-4978 and CIV-4928 reached Ryan over the cap after it began; pictures can also come from a script.
  it('counts pictures a script builds from file names, with no <img> in the page text', () => {
    const html = `<div id="g"></div><script>for (const f of ${JSON.stringify(Array.from({ length: 30 }, (_, i) => `shot-${i}.png`))}) { const i = new Image(); i.src = f; g.append(i); }</script>`;
    expect(reviewPictureCount(html)).toBe(30);
    expect(reviewPictureProblem(html)).toMatch(/30 pictures/);
    expect(reviewPictureCount('<img src="today.png"><img src="today.png">')).toBe(2);
  });

  it('leaves pages last changed before the cap began, and checks every page since', () => {
    expect(reviewPageProblem(img(30), REVIEW_CAP_START - 1)).toBeNull();
    expect(reviewPageProblem(img(30), REVIEW_CAP_START)).toMatch(/30 pictures/);
  });
});

