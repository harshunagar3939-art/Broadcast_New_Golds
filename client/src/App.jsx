import { useEffect, useState, useCallback, useRef } from 'react';
import { api, getToken, setToken, resolveAssetUrl } from './api';

/* ---------------- WhatsApp QR Modal ---------------- */
function WhatsAppModal({ wa, onClose, onRefresh }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Link Your WhatsApp</h3>
          <button className="link close-btn" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {wa.qr ? (
            <div className="qr-box">
              <img src={wa.qr} alt="WhatsApp QR Code" className="qr-img" />
              <p className="muted" style={{ margin: '0.5rem 0 0' }}>
                Scan this code from your WhatsApp mobile app
              </p>
            </div>
          ) : (
            <div className="qr-loading">
              <p className="muted">
                {wa.status === 'connecting' ? 'Initializing WhatsApp session…' : 'Generating QR code…'}
              </p>
              <button className="btn" onClick={onRefresh}>Refresh QR</button>
            </div>
          )}
          <div className="wa-instructions">
            <h4>How to link your WhatsApp:</h4>
            <ol>
              <li>Open <b>WhatsApp</b> on your mobile phone</li>
              <li>Tap <b>Menu</b> (Android) or <b>Settings</b> (iPhone)</li>
              <li>Tap <b>Linked Devices</b> &gt; <b>Link a Device</b></li>
              <li>Point your camera at this QR code to login</li>
            </ol>
          </div>
        </div>
        <div className="modal-foot">
          <button className="link" onClick={onRefresh}>Generate New QR</button>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Login ---------------- */
function Login({ onDone }) {
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      const { token } = await api('/auth/login', { method: 'POST', body: f });
      setToken(token);
      onDone();
    } catch (e) { setErr(e.message); }
  };
  return (
    <div className="login">
      <form onSubmit={submit} className="login-box">
        <h1>GOLD'S GYM</h1>
        <p className="muted">Admin login</p>
        <input placeholder="Username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
        <input type="password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {err && <div className="err">{err}</div>}
        <button className="btn">Login</button>
      </form>
    </div>
  );
}

/* ---------------- Members ---------------- */
function Members({ refreshKey, onChange }) {
  const [mode, setMode] = useState('excel'); // 'excel' | 'manual'
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [list, setList] = useState({ items: [], total: 0, pages: 1 });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);

  const fileInputRef = useRef(null);

  const load = useCallback(async () => {
    setList(await api(`/contacts?search=${encodeURIComponent(search)}&page=${page}`));
  }, [search, page, refreshKey]);
  useEffect(() => { load(); }, [load]);

  const handleFileDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const f = e.dataTransfer.files[0];
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) {
        setSelectedFile(f);
        setErr('');
      } else {
        setErr('Please select a valid Excel (.xlsx, .xls) or CSV file');
      }
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      const f = e.target.files[0];
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) {
        setSelectedFile(f);
        setErr('');
      } else {
        setErr('Please select a valid Excel (.xlsx, .xls) or CSV file');
      }
    }
  };

  const uploadExcel = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setResult(null);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      const res = await api('/contacts/upload', { method: 'POST', body: fd });
      setResult(res);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onChange();
      load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const addManual = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setResult(null);
    setErr('');
    try {
      const res = await api('/contacts', { method: 'POST', body: { text } });
      setResult(res);
      setText('');
      onChange();
      load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const del = async (id) => { await api('/contacts/' + id, { method: 'DELETE' }); onChange(); load(); };
  const toggle = async (c) => { await api('/contacts/' + c._id, { method: 'PATCH', body: { active: !c.active } }); onChange(); load(); };

  return (
    <div className="grid2">
      <section className="panel">
        <h2>Add Contacts</h2>

        <div className="input-tabs">
          <button
            type="button"
            className={mode === 'excel' ? 'sel' : ''}
            onClick={() => { setMode('excel'); setResult(null); setErr(''); }}
          >
            📊 Upload Excel / CSV
          </button>
          <button
            type="button"
            className={mode === 'manual' ? 'sel' : ''}
            onClick={() => { setMode('manual'); setResult(null); setErr(''); }}
          >
            ✍️ Manual Text Entry
          </button>
        </div>

        {mode === 'excel' ? (
          <div>
            <div
              className={`dropzone ${dragOver ? 'dragover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleFileDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              <div className="dropzone-icon">📥</div>
              <div className="dropzone-title">Click to upload or drag &amp; drop Excel file</div>
              <div className="dropzone-desc">Supports .xlsx, .xls, and .csv (Auto-detects Name &amp; Phone columns)</div>
              <button type="button" className="btn" style={{ pointerEvents: 'none' }}>
                Browse Excel File
              </button>
            </div>

            {selectedFile && (
              <div className="file-selected">
                <div className="file-info">
                  <span className="file-name">📄 {selectedFile.name}</span>
                  <span className="file-size">{(selectedFile.size / 1024).toFixed(1)} KB</span>
                </div>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Remove
                </button>
              </div>
            )}

            <button
              className="btn big"
              style={{ marginTop: '0.5rem' }}
              onClick={uploadExcel}
              disabled={!selectedFile || busy}
            >
              {busy ? 'Importing Contacts from Excel…' : 'Import Contacts from Excel'}
            </button>
          </div>
        ) : (
          <div>
            <p className="muted">One number per line. Name is optional: <code>Rahul, 9876543210</code></p>
            <textarea
              rows={9}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'9876543210\nRahul, 9123456780\n+91 98765 43210'}
            />
            <button className="btn" onClick={addManual} disabled={busy || !text.trim()}>
              {busy ? 'Saving…' : 'Save Contacts'}
            </button>
          </div>
        )}

        {err && <div className="err">{err}</div>}

        {result && (
          <div className="note">
            <b>{result.added}</b> added, <b>{result.duplicate}</b> already existed
            {result.total ? <>, out of <b>{result.total}</b> total scanned rows</> : null}
            {result.invalid && result.invalid.length > 0 && (
              <>, <b>{result.invalid.length}</b> invalid: <span className="muted">{result.invalid.slice(0, 5).join(' | ')}</span></>
            )}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="row-between">
          <h2>Saved Members ({list.total})</h2>
          <input className="search" placeholder="Search by name or number" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Number</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.items.map((c) => (
                <tr key={c._id}>
                  <td>{c.name || '—'}</td>
                  <td>+{c.phone}</td>
                  <td><button className={'chip ' + (c.active ? 'on' : 'off')} onClick={() => toggle(c)}>{c.active ? 'Active' : 'Inactive'}</button></td>
                  <td><button className="link" onClick={() => del(c._id)}>Delete</button></td>
                </tr>
              ))}
              {list.items.length === 0 && <tr><td colSpan="4" className="muted">No contacts found. Add contacts using the form on the left.</td></tr>}
            </tbody>
          </table>
        </div>
        {list.pages > 1 && (
          <div className="pager">
            <button className="link" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span>{page} / {list.pages}</span>
            <button className="link" disabled={page >= list.pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------------- Send ---------------- */
function Send({ cfg, activeCount, onSent, wa, onOpenWaModal }) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState(cfg.channel);
  const [err, setErr] = useState('');
  const [camp, setCamp] = useState(null);
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreview, setMediaPreview] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [sending, setSending] = useState(false);

  const mediaInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (mediaPreview?.url) URL.revokeObjectURL(mediaPreview.url);
    };
  }, [mediaPreview]);

  const handleMediaSelect = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setErr('Please select a valid image (PNG, JPG, WEBP) or video (MP4, etc.) file.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setErr('File is too large. Maximum allowed size is 50MB.');
      return;
    }
    setErr('');
    if (mediaPreview?.url) URL.revokeObjectURL(mediaPreview.url);
    const isVideo = file.type.startsWith('video/');
    setMediaFile(file);
    setMediaPreview({
      url: URL.createObjectURL(file),
      type: isVideo ? 'video' : 'image',
      name: file.name,
      size: (file.size / (1024 * 1024)).toFixed(1) + ' MB',
    });
  };

  const removeMedia = () => {
    if (mediaPreview?.url) URL.revokeObjectURL(mediaPreview.url);
    setMediaFile(null);
    setMediaPreview(null);
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!camp) {
      api('/campaigns')
        .then((items) => {
          if (items && items.length > 0) {
            api('/campaigns/' + items[0]._id).then(setCamp).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!camp || camp.status === 'done' || camp.status === 'paused') return;
    const t = setInterval(async () => {
      const c = await api('/campaigns/' + camp._id);
      setCamp(c);
      if (c.status === 'done' || c.status === 'paused') onSent();
    }, 1500);
    return () => clearInterval(t);
  }, [camp]);

  const handleRetry = async (campId, failedCount) => {
    if (wa.status !== 'connected') {
      alert('Please connect WhatsApp from the top bar before retrying.');
      return;
    }
    if (!window.confirm(`Are you sure you want to retry sending to ${failedCount} failed contacts?`)) return;

    setRetrying(true);
    setErr('');
    try {
      const res = await api(`/campaigns/${campId}/retry`, { method: 'POST' });
      const newCamp = await api('/campaigns/' + res.id);
      setCamp(newCamp);
      onSent();
    } catch (e) {
      setErr(e.message);
    } finally {
      setRetrying(false);
    }
  };

  const handleResume = async (campId) => {
    if (wa.status !== 'connected') {
      alert('Please connect WhatsApp from the top bar first.');
      return;
    }
    setRetrying(true);
    setErr('');
    try {
      await api(`/campaigns/${campId}/resume`, { method: 'POST' });
      const updated = await api('/campaigns/' + campId);
      setCamp(updated);
    } catch (e) {
      setErr(e.message);
    } finally {
      setRetrying(false);
    }
  };

  const send = async () => {
    setErr('');
    if (channel === 'whatsapp' && wa.status !== 'connected') {
      setErr('WhatsApp is not connected. Please connect WhatsApp from the top bar before sending.');
      return;
    }
    if (channel === 'sms' && mediaFile) {
      setErr('SMS channel does not support media attachments. Please select WhatsApp or remove the media.');
      return;
    }
    const confirmMsg = mediaFile
      ? `Are you sure you want to send this broadcast with ${mediaPreview?.type} to ${activeCount} contacts via "${channel}"?`
      : `Are you sure you want to send this broadcast to ${activeCount} contacts via "${channel}"?`;
    if (!window.confirm(confirmMsg)) return;

    setSending(true);
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('message', message.trim());
      fd.append('channel', channel);
      if (mediaFile) {
        fd.append('media', mediaFile);
      }
      const { id } = await api('/campaigns', { method: 'POST', body: fd });
      setCamp(await api('/campaigns/' + id));
      setTitle('');
      setMessage('');
      removeMedia();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSending(false);
    }
  };

  const pct = camp && camp.total ? Math.round(((camp.sent + camp.failed) / camp.total) * 100) : 0;
  const over = activeCount > cfg.max;
  const waBlocked = channel === 'whatsapp' && wa.status !== 'connected';
  const hasContent = (message && message.trim().length > 0) || !!mediaFile;
  const isSmsBlocked = channel === 'sms' && !!mediaFile;

  return (
    <div className="grid2">
      <section className="panel">
        <h2>Send New Broadcast / Offer</h2>
        <label>Campaign Name (for your records)</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Summer Sale – 3 months + 1 free"
        />

        {/* Media Attachment Section */}
        <div className="media-section">
          <div className="media-header">
            <label>Attach Image or Video (Optional)</label>
            {mediaFile && (
              <button type="button" className="link" onClick={removeMedia} style={{ fontSize: '0.85rem' }}>
                ✕ Remove Media
              </button>
            )}
          </div>

          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*,video/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleMediaSelect(e.target.files[0]);
              }
            }}
          />

          {!mediaFile ? (
            <div
              className={`media-dropzone ${dragOver ? 'dragover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                  handleMediaSelect(e.dataTransfer.files[0]);
                }
              }}
              onClick={() => mediaInputRef.current?.click()}
            >
              <div className="media-dropzone-icon">📷 / 🎥</div>
              <div className="media-dropzone-text">Click to attach Image or Video, or drag &amp; drop</div>
              <div className="media-dropzone-sub">Supports JPG, PNG, WEBP, MP4, MOV (up to 50MB)</div>
            </div>
          ) : (
            <div className="media-preview-card">
              <div className="media-preview-media">
                {mediaPreview?.type === 'video' ? (
                  <video src={mediaPreview.url} className="media-preview-vid" muted autoPlay loop playsInline />
                ) : (
                  <img src={mediaPreview?.url} alt="Preview" className="media-preview-img" />
                )}
              </div>
              <div className="media-preview-info">
                <span className={`media-badge ${mediaPreview?.type}`}>
                  {mediaPreview?.type === 'video' ? '🎥 Video' : '📷 Image'}
                </span>
                <span className="media-preview-title">{mediaPreview?.name}</span>
                <span className="media-preview-meta">{mediaPreview?.size}</span>
              </div>
            </div>
          )}
        </div>

        <label>{mediaFile ? 'Message Caption (Sent with Media)' : 'Message'}</label>
        <textarea
          rows={7}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={
            mediaFile
              ? "Gold's Gym: Check out our newest offer! Enjoy premium workouts with exclusive membership perks."
              : "Gold's Gym: Special Offer! Get 3 months FREE with an annual membership. Offer valid until Nov 10."
          }
        />
        <div className="row-between"><span className="muted">{message.length} characters</span></div>

        <label>Delivery Channel</label>
        <div className="seg">
          {[['mock', 'Test'], ['sms', 'SMS'], ['whatsapp', 'WhatsApp']].map(([v, l]) => (
            <button key={v} className={channel === v ? 'sel' : ''} onClick={() => setChannel(v)}>{l}</button>
          ))}
        </div>

        {channel === 'mock' && (
          <p className="muted">Test mode does not send real messages; it only saves them to history.</p>
        )}

        {isSmsBlocked && (
          <div className="err" style={{ marginTop: '0.5rem' }}>
            ⚠️ SMS channel does not support image or video attachments. Please switch to <b>WhatsApp</b> to send media.
          </div>
        )}

        {channel === 'whatsapp' && (
          wa.status === 'connected' ? (
            <div className="wa-card-note ok">
              ✅ Messages {mediaFile ? `with ${mediaPreview?.type}` : ''} will be sent directly from your connected WhatsApp: <b>+{wa.user?.phone}</b>
            </div>
          ) : (
            <div className="wa-card-note warn">
              ⚠️ WhatsApp is not connected. Please{' '}
              <button type="button" className="link" onClick={onOpenWaModal} style={{ fontWeight: 600 }}>
                Scan QR Code &amp; Login
              </button>{' '}
              to send WhatsApp broadcasts.
            </div>
          )
        )}

        {err && <div className="err">{err}</div>}
        {over && <div className="err">{activeCount} active contacts exceed the limit of {cfg.max}. Please deactivate some contacts.</div>}
        <button
          className="btn big"
          disabled={!title || !hasContent || !activeCount || over || waBlocked || isSmsBlocked || sending || (camp && camp.status === 'running')}
          onClick={send}
        >
          {sending
            ? 'Starting Broadcast…'
            : waBlocked
            ? 'Connect WhatsApp First'
            : isSmsBlocked
            ? 'Media not supported on SMS'
            : `Send to ${activeCount} Contacts`}
        </button>
      </section>

      <section className="panel">
        <h2>Broadcast Progress</h2>
        {!camp && <p className="muted">Live progress will appear here once sending starts.</p>}
        {camp && (
          <>
            <h3>{camp.title}</h3>
            {camp.mediaUrl && (
              <div className="camp-media-box">
                {camp.mediaType === 'video' ? (
                  <video src={resolveAssetUrl(camp.mediaUrl)} controls className="camp-media-vid" />
                ) : (
                  <img src={resolveAssetUrl(camp.mediaUrl)} alt={camp.title} className="camp-media-img" />
                )}
              </div>
            )}
            <div className="bar"><div style={{ width: pct + '%' }} /></div>
            <p>
              {camp.status === 'done' ? 'Completed' : camp.status === 'paused' ? 'Paused' : 'Sending…'} — <b>{camp.sent}</b> sent, <b>{camp.failed}</b> failed out of {camp.total} total
            </p>

            {/* Retry Failed Contacts Action */}
            {camp.failed > 0 && camp.status === 'done' && (
              <div
                style={{
                  margin: '1rem 0',
                  padding: '1rem',
                  background: '#231815',
                  border: '1px solid #7c2d12',
                  borderRadius: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ color: '#f87171', fontWeight: 600 }}>⚠️ {camp.failed} Contacts Failed</div>
                    <div className="muted" style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                      You can retry sending to only the {camp.failed} failed contacts without re-sending to the {camp.sent} members who already received it.
                    </div>
                  </div>
                  <button
                    className="btn"
                    style={{ background: '#ea580c', borderColor: '#ea580c', color: '#fff', fontWeight: 600 }}
                    disabled={retrying || wa.status !== 'connected'}
                    onClick={() => handleRetry(camp._id, camp.failed)}
                  >
                    {retrying ? 'Starting Retry…' : `🔄 Retry ${camp.failed} Failed Contacts`}
                  </button>
                </div>
                {wa.status !== 'connected' && (
                  <div style={{ color: '#fbbf24', fontSize: '0.8rem', marginTop: '0.5rem' }}>
                    * Connect WhatsApp from the top bar before clicking retry.
                  </div>
                )}
              </div>
            )}

            {/* Paused Campaign Resume Action */}
            {camp.status === 'paused' && (
              <div
                style={{
                  margin: '1rem 0',
                  padding: '1rem',
                  background: '#242014',
                  border: '1px solid #78350f',
                  borderRadius: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ color: '#fbbf24', fontWeight: 600 }}>⏸️ Broadcast Paused</div>
                    <div className="muted" style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                      Broadcast paused because WhatsApp connection was interrupted. Make sure WhatsApp is connected and resume.
                    </div>
                  </div>
                  <button
                    className="btn"
                    disabled={retrying || wa.status !== 'connected'}
                    onClick={() => handleResume(camp._id)}
                  >
                    {retrying ? 'Resuming…' : '▶️ Resume Broadcast'}
                  </button>
                </div>
              </div>
            )}

            {camp.logs && camp.logs.some((l) => l.status === 'failed') && (
              <details><summary>Failed contacts</summary>
                <ul className="faillist">
                  {camp.logs.filter((l) => l.status === 'failed').slice(0, 30).map((l) => <li key={l.phone}>+{l.phone}: {l.error}</li>)}
                </ul>
              </details>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/* ---------------- History ---------------- */
function History({ refreshKey, wa, onSelectCampaign }) {
  const [items, setItems] = useState([]);
  const [retryingId, setRetryingId] = useState(null);

  const load = useCallback(() => {
    api('/campaigns').then(setItems);
  }, []);

  useEffect(() => {
    load();
  }, [refreshKey, load]);

  const handleRetryFromHistory = async (c) => {
    if (wa && wa.status !== 'connected') {
      alert('Please connect WhatsApp from the top bar first.');
      return;
    }
    if (!window.confirm(`Are you sure you want to retry sending "${c.title}" to ${c.failed} failed contacts?`)) {
      return;
    }
    setRetryingId(c._id);
    try {
      const res = await api(`/campaigns/${c._id}/retry`, { method: 'POST' });
      load();
      if (onSelectCampaign) {
        onSelectCampaign(res.id);
      }
    } catch (e) {
      alert('Failed to retry: ' + e.message);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <section className="panel">
      <h2>Broadcast History</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Campaign</th>
              <th>Media</th>
              <th>Channel</th>
              <th>Sent</th>
              <th>Failed</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c._id}>
                <td>{new Date(c.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td><b>{c.title}</b><div className="muted clamp">{c.message || (c.mediaType ? `[${c.mediaType.toUpperCase()} ONLY]` : '—')}</div></td>
                <td>
                  {c.mediaUrl ? (
                    <a
                      href={resolveAssetUrl(c.mediaUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className={`media-tag ${c.mediaType === 'video' ? 'vid' : 'img'}`}
                      title={c.mediaFilename || 'View Media'}
                    >
                      {c.mediaType === 'video' ? '🎥 Video' : '📷 Image'}
                    </a>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>{c.channel}</td>
                <td>{c.sent}/{c.total}</td>
                <td>
                  <span style={{ color: c.failed > 0 ? '#f87171' : 'inherit', fontWeight: c.failed > 0 ? 600 : 'normal' }}>
                    {c.failed}
                  </span>
                </td>
                <td>
                  {c.failed > 0 ? (
                    <button
                      className="btn"
                      style={{ padding: '0.25rem 0.6rem', fontSize: '0.8rem', background: '#ea580c', borderColor: '#ea580c' }}
                      disabled={retryingId === c._id}
                      onClick={() => handleRetryFromHistory(c)}
                      title="Retry sending only to failed contacts"
                    >
                      {retryingId === c._id ? 'Retrying…' : `🔄 Retry (${c.failed})`}
                    </button>
                  ) : (
                    <span className="muted" style={{ fontSize: '0.85rem' }}>—</span>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan="7" className="muted">No broadcast campaigns sent yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------------- App ---------------- */
export default function App() {
  const [authed, setAuthed] = useState(!!getToken());
  const [tab, setTab] = useState('members');
  const [cfg, setCfg] = useState({ max: 1000, channel: 'mock' });
  const [count, setCount] = useState(0);
  const [key, setKey] = useState(0);
  const [wa, setWa] = useState({ status: 'disconnected', qr: null, user: null });
  const [showWaModal, setShowWaModal] = useState(false);

  const bump = () => setKey((k) => k + 1);

  // Poll WhatsApp Status
  const fetchWaStatus = useCallback(async () => {
    if (!authed) return;
    try {
      const data = await api('/whatsapp/status');
      setWa(data);
      if (data.status === 'connected') {
        setShowWaModal(false);
      }
    } catch {}
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    fetchWaStatus();
    const intervalTime = showWaModal || wa.status === 'connecting' || wa.status === 'qr' ? 2000 : 6000;
    const timer = setInterval(fetchWaStatus, intervalTime);
    return () => clearInterval(timer);
  }, [authed, showWaModal, wa.status, fetchWaStatus]);

  const handleConnectWa = async () => {
    setShowWaModal(true);
    try {
      const data = await api('/whatsapp/connect', { method: 'POST' });
      setWa(data);
    } catch (e) {
      alert('Failed to connect WhatsApp: ' + e.message);
    }
  };

  const handleDisconnectWa = async () => {
    if (!window.confirm('Are you sure you want to log out from this WhatsApp session?')) return;
    try {
      const data = await api('/whatsapp/disconnect', { method: 'POST' });
      setWa(data);
    } catch (e) {
      alert('Failed to disconnect: ' + e.message);
    }
  };

  useEffect(() => {
    if (!authed) return;
    api('/config').then(setCfg);
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    api('/contacts?page=1').then(() => {}).catch(() => {});
    (async () => {
      let page = 1, active = 0, pages = 1;
      do {
        const r = await api(`/contacts?page=${page}`);
        active += r.items.filter((c) => c.active).length;
        pages = r.pages; page++;
      } while (page <= pages);
      setCount(active);
    })();
  }, [authed, key]);

  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  return (
    <>
      <header className="top">
        <div className="brand">GOLD'S GYM <span>Broadcast Sender</span></div>
        <nav>
          {[['members', 'Members'], ['send', 'Send Broadcast'], ['history', 'History']].map(([k, l]) => (
            <button key={k} className={tab === k ? 'sel' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>

        {/* WhatsApp Top Bar Status & Login */}
        <div className="wa-bar">
          {wa.status === 'connected' ? (
            <div className="wa-status connected">
              <span className="dot on" />
              <span className="wa-text">WhatsApp: <b>+{wa.user?.phone}</b></span>
              <button className="link wa-btn" onClick={handleDisconnectWa} title="Disconnect WhatsApp">Disconnect</button>
            </div>
          ) : (
            <div className="wa-status disconnected">
              <span className={`dot ${wa.status === 'qr' || wa.status === 'connecting' ? 'warn' : 'off'}`} />
              <span className="wa-text">
                {wa.status === 'qr' ? 'Waiting for scan…' : wa.status === 'connecting' ? 'Connecting…' : 'WhatsApp Disconnected'}
              </span>
              <button className="btn wa-connect-btn" onClick={handleConnectWa}>
                {wa.status === 'qr' ? 'View QR' : 'Connect WhatsApp'}
              </button>
            </div>
          )}
        </div>

        <button className="link" onClick={() => { setToken(null); setAuthed(false); }}>Logout</button>
      </header>

      <main>
        {tab === 'members' && <Members refreshKey={key} onChange={bump} />}
        {tab === 'send' && (
          <Send
            cfg={cfg}
            activeCount={count}
            onSent={bump}
            wa={wa}
            onOpenWaModal={handleConnectWa}
          />
        )}
        {tab === 'history' && (
          <History
            refreshKey={key}
            wa={wa}
            onSelectCampaign={() => {
              setTab('send');
              bump();
            }}
          />
        )}
      </main>

      {/* WhatsApp QR Modal */}
      {showWaModal && (
        <WhatsAppModal
          wa={wa}
          onClose={() => setShowWaModal(false)}
          onRefresh={handleConnectWa}
        />
      )}
    </>
  );
}
