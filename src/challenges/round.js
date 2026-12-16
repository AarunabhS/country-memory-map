// The view supplies canonical country IDs and a clock. No timers, UI or storage
// live in these rules. Tokens belong to one round and one answer opportunity.
let serial = 0;

export class ChallengeRound {
  constructor({ mode, timed = false, seconds, count, anchor, neighbours, atlas, questions, draw }) {
    this.id = ++serial;
    this.mode = mode;
    this.anchor = anchor;
    this.neighbours = neighbours;
    this.atlas = atlas;
    this.timed = timed;
    const duration = Number.isInteger(seconds) && seconds >= 5 && seconds <= 120 ? seconds : mode === 'border-rush' ? 60 : 20;
    this.duration = timed ? duration * 1000 : 0;
    this.limit = [3,5,10].includes(count) ? count : 5;
    this.draw = draw || (number => questions?.[number - 1]);
    this.lives = mode === 'survival' ? 3 : null;
    this.score = this.correct = this.attempts = this.skips = this.revision = 0;
    this.used = new Set();
    this.history = [];
    this.started = this.ended = this.deadline = null;
    this.phase = 'preparing';
    this.number = 1;
    this.clue = 0;
    if (mode === 'atlas-chain') this.used.add(anchor);
    if (this.series) this.question = this.draw(this.number, 0);
    if ((mode === 'border-rush' && !neighbours?.length) ||
        (mode === 'atlas-chain' && !atlas?.has(anchor)) ||
        (this.series && !this.question)) throw new Error('No eligible questions');
  }

  get series() { return !['border-rush','atlas-chain'].includes(this.mode); }
  get token() { return [this.id,this.number,this.revision].join('/'); }
  get value() { return this.mode === 'country-detective' ? 1000 - 200 * this.clue : 1; }
  get letter() { return this.atlas.get(this.anchor).last; }
  get total() {
    if (this.neighbours) return this.neighbours.length;
    if (this.series) return this.history.length;
    return this.attempts;
  }

  ready(token, now) {
    if (token !== this.token || this.phase !== 'preparing') return false;
    this.phase = 'answer';
    this.started ??= now;
    this.deadline = this.duration ? now + this.duration : null;
    if (this.mode === 'atlas-chain' && !this.hasSuccessor()) this.finish('chain', now);
    return true;
  }

  hasSuccessor() {
    const letter = this.letter;
    for (const [id, edge] of this.atlas) {
      if (!this.used.has(id) && edge.first === letter) return true;
    }
    return false;
  }

  tick(token, now) {
    if (token !== this.token || this.phase !== 'answer' || this.deadline === null || now < this.deadline) return null;
    // Expiry wins on the exact boundary even when a hidden tab suspended polling.
    if (this.mode === 'survival') return this.reveal('timeout', this.deadline);
    return this.finish('timeout', this.deadline);
  }

  submit(token, id, now, { skip = false } = {}) {
    if (token !== this.token || this.phase !== 'answer') return null;
    const expired = this.tick(token, now);
    if (expired) return expired;
    if (skip && this.mode !== 'country-detective') return null;
    if (this.question?.options && !this.question.options.includes(id)) return null;
    if (this.used.has(id)) return { kind:'duplicate', id };
    if (skip) this.skips++;
    else this.attempts++;

    if (this.mode === 'border-rush') {
      if (!this.neighbours.includes(id)) return { kind:'wrong', id };
      this.used.add(id);
      this.score = ++this.correct;
      this.revision++;
      if (this.correct === this.neighbours.length) return this.finish('complete', now);
      return { kind:'accepted', id };
    }

    if (this.mode === 'atlas-chain') {
      if (!id || this.atlas.get(id)?.first !== this.letter) return { kind:'wrong', id };
      this.used.add(id);
      this.anchor = id;
      this.score = ++this.correct;
      this.number++;
      if (!this.hasSuccessor()) return this.finish('chain', now);
      if (this.timed) this.deadline = now + this.duration;
      return { kind:'accepted', id };
    }

    const correct = !skip && id === this.question.target;
    if (!correct && this.mode === 'country-detective' && this.clue < 4) {
      this.clue++;
      this.revision++;
      return { kind:skip ? 'clue' : 'wrong', id };
    }
    return this.reveal(correct ? 'correct' : skip ? 'skipped' : 'miss', now);
  }

  reveal(kind, now) {
    this.phase = 'feedback';
    this.deadline = null;
    this.revision++;
    const credit = kind === 'correct' ? this.value : 0;
    if (credit) { this.score += credit; this.correct++; }
    else if (this.lives !== null) this.lives--;
    const { target, topic, landmark, prompt } = this.question;
    const recap = landmark ? landmark.title + ', ' + landmark.location :
      topic === 'Location' ? this.question.fact : prompt;
    this.history.push({ target, topic, prompt:recap, kind, credit });
    if (this.lives === 0 || (this.mode !== 'survival' && this.number === this.limit)) {
      this.ended = now;
      this.reason = this.lives === 0 ? 'lives' : 'complete';
    }
    return { kind, credit };
  }

  unavailable(token, now) {
    if (token !== this.token || this.mode !== 'survival' || this.phase !== 'preparing') return null;
    const question = this.draw(this.number,this.correct,this.question.topic);
    if (!question) return this.finish('exhausted',now);
    this.question = question;
    this.revision++;
    return {kind:'replacement'};
  }

  next(token, now) {
    if (token !== this.token || this.phase !== 'feedback') return null;
    if (this.reason) return this.finish(this.reason, now);
    const question = this.draw(this.number + 1, this.correct);
    if (!question) return this.finish('exhausted', now);
    this.question = question;
    this.number++;
    this.clue = 0;
    this.phase = 'preparing';
    return { kind:'next' };
  }

  finish(reason, now) {
    if (this.phase === 'results' || this.phase === 'disposed') return null;
    if (reason === 'manual' && this.deadline !== null && now >= this.deadline) {
      const expired = this.tick(this.token, now);
      if (this.phase === 'results') return expired;
    }
    this.deadline = null;
    this.phase = 'results';
    this.reason ||= reason;
    this.ended ??= now;
    this.revision++;
    return { kind:'results' };
  }

  dispose() {
    this.phase = 'disposed';
    this.deadline = null;
    this.revision++;
  }
}
