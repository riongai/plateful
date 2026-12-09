/* P.notes: the plan page's database interface (window.claude.use('db'), collection 'notes'), over log files.
   Docs of the current block live in log/<blockId>/w<wk>-<sid>.json as {docs: {<id>: doc}, done?: ms}.
   set/delete resolve when the file is saved on the phone; they reject with {code} like the artifact db:
   'quota_exceeded' when the phone is out of space, 'unavailable' for anything else (the page retries). */
(function () {
  'use strict';
  const P = window.P;
  const ID = /^w(\d+)-(.+)-([^-]+)$/;

  function blockId() {
    const c = P.store.get('program/current.json');
    return c && typeof c.block === 'string' ? c.block : null;
  }
  const fileOf = (block, wk, sid) => 'log/' + block + '/w' + wk + '-' + sid + '.json';

  function snapshot() {
    const b = blockId();
    const docs = [];
    if (b) {
      P.store.list('log/' + b + '/').forEach((p) => {
        const f = P.store.get(p);
        const map = f && f.docs && typeof f.docs === 'object' ? f.docs : {};
        Object.keys(map).forEach((id) => { const v = map[id]; docs.push({ id: id, data: () => P.clone(v) }); });
      });
    }
    return { metadata: { fromCache: false }, docs: docs };
  }

  function fail(code, cause) {
    const e = new Error('notes: ' + code);
    e.code = code;
    if (cause) e.cause = cause;
    return e;
  }
  /* blk: the block the row was typed in (carried from typing time, so a save pending across a block switch
     still lands in its own folder); defaults to the current block */
  function write(id, obj, blk) {
    return new Promise((resolve, reject) => {
      const b = blk || blockId();
      const m = ID.exec(id);
      if (!b || !m) { reject(fail('unavailable')); return; }
      const wk = obj ? obj.wk : +m[1];
      const sid = obj ? obj.sid : m[2];
      const n = obj ? obj.n : m[3];
      if (obj && 'w' + wk + '-' + sid + '-' + n !== id) { reject(fail('invalid_argument')); return; } // id and fields must agree
      const path = fileOf(b, wk, sid);
      const f = P.store.get(path) || { docs: {} };
      if (!f.docs || typeof f.docs !== 'object') f.docs = {};
      if (obj) f.docs[id] = P.clone(obj); else delete f.docs[id];
      const msg = 'log w' + wk + '-' + sid + ' ' + n + (obj ? '' : ' cleared');
      let p;
      try { p = P.store.put(path, f, msg); } catch (e) { reject(fail('unavailable', e)); return; }
      p.then(() => resolve(), (e) => reject(fail(e && e.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable', e)));
    });
  }

  P.notes = {
    blockId: blockId,
    fileOf: fileOf,
    collection(name) {
      return {
        onSnapshot(next, error) {
          let live = true;
          let off = null;
          if (name !== 'notes') { setTimeout(() => error && error(fail('not_granted')), 0); return () => {}; }
          P.store.ready.then(() => {
            if (!live) return;
            try { next(snapshot()); } catch (e) { console.error('[notes] listener threw', e); }
            off = P.store.on('', (paths) => {
              const b = blockId();
              if (!paths.some((p) => (b && p.startsWith('log/' + b + '/')) || p.startsWith('program/'))) return;
              try { next(snapshot()); } catch (e) { console.error('[notes] listener threw', e); }
            });
          });
          return () => { live = false; if (off) off(); };
        },
      };
    },
    doc(path, blk) {
      const m = /^notes\/(.+)$/.exec(path);
      if (!m) throw new Error('[notes] unexpected doc path ' + path);
      const id = m[1];
      return { set: (data) => write(id, data, blk), delete: () => write(id, null, blk) };
    },
    /* is the file holding this doc on the phone (not only in memory)? */
    isSaved(id, blk) {
      const b = blk || blockId();
      const m = ID.exec(id);
      return !b || !m ? true : P.store.isSaved(fileOf(b, m[1], m[2]));
    },
  };
})();
