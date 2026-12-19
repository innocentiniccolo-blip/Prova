'use strict';
const session = require('express-session');
const UN_GIORNO = 24 * 60 * 60 * 1000;

/** Sessioni salvate su SQLite: restano valide anche se il programma viene riavviato. */
class SqliteStore extends session.Store {
  constructor(db) {
    super();
    this.qGet = db.prepare('SELECT dati FROM sessioni WHERE sid = ? AND scade > ?');
    this.qSet = db.prepare('INSERT INTO sessioni (sid, dati, scade) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET dati = excluded.dati, scade = excluded.scade');
    this.qDel = db.prepare('DELETE FROM sessioni WHERE sid = ?');
    this.qPurge = db.prepare('DELETE FROM sessioni WHERE scade <= ?');
    setInterval(() => this.qPurge.run(Date.now()), 60 * 60 * 1000).unref();
  }
  scadenza(s) { return s?.cookie?.expires ? new Date(s.cookie.expires).getTime() : Date.now() + UN_GIORNO; }
  get(sid, cb) { try { const r = this.qGet.get(sid, Date.now()); cb(null, r ? JSON.parse(r.dati) : null); } catch (e) { cb(e); } }
  set(sid, s, cb) { try { this.qSet.run(sid, JSON.stringify(s), this.scadenza(s)); cb?.(null); } catch (e) { cb?.(e); } }
  destroy(sid, cb) { try { this.qDel.run(sid); cb?.(null); } catch (e) { cb?.(e); } }
  touch(sid, s, cb) { this.set(sid, s, cb); }
}
module.exports = SqliteStore;
