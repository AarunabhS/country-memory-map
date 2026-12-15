# Solo challenge content and scoring

**VERIFIED CURRENT ARCHITECTURE** · Local pilot 1 · Reviewed 15 December 2026

A round reads the game’s adapted country records. Names, IDs and accepted spellings stay aligned with the original map. Editorial lists constrain which questions the pilot may ask. They never rewrite player data, source geometry, flags or the generated border file.

## Source conventions

- Use the existing 195-country game set. The local name is the visible answer. Regional clues use the game’s region terms. For cross-checks see [UN M49](https://unstats.un.org/unsd/methodology/m49/overview/).
- The checks use [GeoNames country information](https://download.geonames.org/export/dump/countryInfo.txt), retrieved 15 December 2026. Credit [GeoNames](https://www.geonames.org/export/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The external answer book maps codes to English names and uses the capital and land-neighbour fields. English spelling and diacritics can differ from the game. No GeoNames download occurs during play.
- Per-photo attribution, source files, background reading, terms and permitted reuse are in [the landmark credit sheet](../public/landmarks/CREDITS.md). Preserve it with the media and review the terms of any replacement. The image licence need not cover a new crop or composite in the same way. Check adaptations before publication.

## Border Rush

[Reviewed sets](../src/challenges/geography.js) describe 46 starting countries by three-letter ISO code. The runtime checks equality with the existing graph after its names resolve to country IDs. A missing reverse edge, self-edge, duplicate or disagreement excludes the whole prompt. The game accepts typed aliases through the usual validator. Each new land neighbour is one point. Germany has nine and Portugal has one. A repeat adds nothing.

Count a shared land boundary of positive length. A water crossing or a point contact is insufficient. Use the reviewed pilot sets only. Lesotho and South Africa test an enclave. San Marino and Monaco each have a single neighbour. The list omits incomplete or convention-sensitive prompts, including Italy and Vatican coverage, Canada and Denmark across Hans Island, and France, Spain and Brazil where overseas territory affects a full list. An excluded prompt can still be a valid answer to another question. No attempt is made to turn the graph into a general statement of sovereignty. A generated shared edge or a symmetric pair alone cannot qualify a new prompt.

Practice has no deadline. Timed play allows 60 seconds in total. Completion or expiry shows the found and missed neighbours. Early termination permits review without awarding a best.

## Atlas Chain

[The letter table](../src/challenges/geography.js) derives the first and last English A–Z letters of all 195 displayed names after accent decomposition and case folding. Resolve aliases before taking letters. India → Australia → Argentina is valid. USA resolves to United States of America, which ends in A. The Bahamas starts with T. Each canonical ID can occur once, including the seed.

Practice and 20 seconds per link have separate bests. A repeat or a wrong letter leaves the same clock running. A valid link resets it. Run out of unused successors and the chain succeeds. Ending a chain voluntarily banks its length. The review shows the seed and every link.

## Country Detective

[Thirty cases](../src/challenges/detective.js) combine the continent of the capital, a detail visible on the game’s flag, a geographic or cultural clue, a landmark and a checked capital. Each returned case carries its review date, version, GeoNames page, local flag and reference. Ineligible or conflicting final clues are removed. The tests compare the final clue with the entire capital list and check the content for country-name leaks.

A round draws five distinct countries. Each correct answer earns 1,000, 800, 600, 400 or 200 according to the current clue. A wrong guess or an explicit reveal advances one clue. A miss or reveal at the last clue scores zero. Review includes the accepted country and a clue. Skipped clues are counted separately from attempts.

## Landmark Hunter

[The catalog](../src/challenges/landmarks.js) contains 30 photographs from 29 countries. Five different countries are drawn per round. Each offers four distinct choices and awards one point. Both the photograph and the descriptive alternative are available before answering. The source link appears with the reveal so its filename cannot disclose the country in advance. The answer includes the landmark, location and a short fact.

Keep the original supplied JPEG thumbnails and numeric local filenames. The [SHA-256 inventory](../public/landmarks/SHA256SUMS) covers 1,706,777 bytes of images. Only the active image loads in the hosted game. The portable HTML embeds all 30 so that offline solo play has the same content. A failed image offers the same question as text.

## Globe Drop

[The location table](../src/challenges/locations.js) stores one reviewed interior point per eligible country, in longitude and latitude order. The pilot includes 46 countries. Validation handles multi-part polygons, holes and the 180° meridian. An edge, water or a hole is ineligible. Unit checks also test that no second playable polygon contains the point. Pick five countries uniformly without replacement. The local camera centres the marked point and the question waits for rendering before accepting an answer.

The marker is unlabelled. The nonvisual clue carries no point cost. A missing canvas uses that clue with the same choices. Reveal shows the name and wider region. Each correct answer is worth one point. No interactive Home globe or SVG input is reused as a hidden answer control.

## Survival

[The deck](../src/challenges/survival.js) shuffles one flag, capital, border, landmark and location question into each group of five when all topics work. A failed visual retires its topic for this run and replaces the question for free. A border question has exactly one valid neighbour among the choices. The question bank is finite to bound both repetition and the size of the review.

Start with three lives. Each correct answer earns one point. One error or timeout costs one life. The next level starts after every five correct answers. Six levels combine three editorial bands with progressively closer distractors. Practice is untimed. A timed question allows 20 seconds from readiness. Each question resolves once, even when a tab returns late. The pilot ends at zero lives, 30 answered questions, or earlier exhaustion of the available content. Review identifies missed topics.

## Updates

Check both rule and content suites after any change. Use a new record namespace when the available rules or scoring stop being comparable. Verify the local file inventory, all references, accessible clues and the hosted and portable builds. Change one mode switch at a time if an issue is isolated. The modes share content suppliers, so recheck Survival after a change to any supplier.
