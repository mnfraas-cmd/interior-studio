import { useEffect, useState } from 'react';
import { Archive, Download, History, KeyRound, LogOut, RotateCcw, Trash2, Upload } from 'lucide-react';
import { Dialog } from '../Dialog';
import { useUiStore } from '../../store/uiStore';
import { useProjectStore } from '../../store/projectStore';
import { useStatusStore } from '../../store/projectActions';
import { askConfirm } from '../../store/confirmStore';
import { ApiError, authApi, cloudGc, cloudSaveProject, cloudStorageInfo, cloudTrash, cloudVersions, isCloud } from '../../persistence/cloud';
import { downloadBackup, restoreBackup, BACKUP_EXTENSION, type RestoreReport } from '../../persistence/backup';
import { validateProject } from '../../model/validate';
import { useSessionStore } from './sessionStore';
import { RecoveryCodes } from './LoginScreen';

/**
 * Opslag, back-up en account (fase 9). Online: account, versiegeschiedenis, prullenbak, opslaggebruik
 * en back-ups. Lokaal: back-up maken en terugzetten (zo verhuis je alles naar de online versie).
 */

const mb = (b: number) => `${(b / 1048576).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MB`;
const when = (iso: string) => {
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  const d = new Date(m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });
};
const LIMIT_BYTES = 10 * 1024 ** 3;

export function StorageDialog() {
  const open = useUiStore((s) => s.dialog === 'storage');
  return open ? <Panel /> : null;
}

function BackupSection() {
  const [busy, setBusy] = useState('');
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [error, setError] = useState('');
  const restore = async (file: File | undefined) => {
    if (!file) return;
    const ok = await askConfirm({
      title: 'Back-up terugzetten',
      message: `Alle projecten, bibliotheekitems, instellingen en bestanden uit “${file.name}” worden ${isCloud() ? 'online' : 'in deze browser'} gezet. Projecten met hetzelfde id worden overschreven${isCloud() ? '; de vorige versie blijft in de versiegeschiedenis' : ''}.`,
      confirmLabel: 'Terugzetten',
    });
    if (!ok) return;
    setError('');
    setReport(null);
    try {
      const r = await restoreBackup(file, (d, t, label) => setBusy(`${d} van ${t}: ${label}`));
      setReport(r);
      useStatusStore.getState().setMessage(`Back-up teruggezet: ${r.projects} project(en), ${r.products} producten, ${r.materials} materialen, ${r.assets} bestanden.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Terugzetten mislukt.');
    } finally {
      setBusy('');
    }
  };
  return (
    <section>
      <h4>
        <Archive size={13} /> Back-up
      </h4>
      <p className="muted small">Eén bestand met al je projecten, de product- en materialenbibliotheek, collecties, instellingen en alle bestanden. API-sleutels zitten er nooit in.</p>
      <div className="mb-row">
        <button type="button" className="btn primary" onClick={() => void downloadBackup()} data-testid="backup-download">
          <Download size={13} /> Back-up downloaden
        </button>
        <label className="btn">
          <Upload size={13} /> Back-up terugzetten
          <input type="file" accept={BACKUP_EXTENSION} hidden aria-label="Back-up kiezen" onChange={(e) => void restore(e.target.files?.[0])} data-testid="backup-restore" />
        </label>
      </div>
      {busy && <p className="small progress-line">Bezig: {busy}</p>}
      {error && <p className="warn-note small">{error}</p>}
      {report && (
        <p className="small" data-testid="restore-report">
          Teruggezet: {report.projects} project(en), {report.products} producten, {report.materials} materialen, {report.collections} collecties, {report.assets} bestanden.
          {report.failedAssets.length > 0 && <span className="warn-text"> Niet gelukt: {report.failedAssets.join(', ')}.</span>}
        </p>
      )}
      {!isCloud() && <p className="muted small">Verhuizen naar de online versie: maak hier een back-up, log in op de online Interior Studio en kies daar “Back-up terugzetten”.</p>}
    </section>
  );
}

function AccountSection() {
  const email = useSessionStore((s) => s.email);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const change = async () => {
    setMsg('');
    try {
      await authApi.changePassword(current, next);
      setMsg('Wachtwoord gewijzigd. Andere apparaten moeten opnieuw inloggen.');
      setCurrent('');
      setNext('');
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Wijzigen mislukt.');
    }
  };
  const newCodes = async () => {
    setMsg('');
    try {
      setCodes((await authApi.recoveryCodes(current)).recoveryCodes);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Mislukt.');
    }
  };
  const logout = async (all: boolean) => {
    const st = useProjectStore.getState();
    if (st.revision !== st.savedRevision) {
      const go = await askConfirm({ title: 'Uitloggen', message: 'Er zijn wijzigingen die nog worden opgeslagen. Toch uitloggen?', confirmLabel: 'Uitloggen', danger: true });
      if (!go) return;
    }
    await (all ? authApi.logoutAll() : authApi.logout()).catch(() => undefined);
    window.location.reload();
  };
  if (codes.length) return <section><RecoveryCodes codes={codes} email={email ?? ''} onDone={() => setCodes([])} doneLabel="Klaar" /></section>;
  return (
    <section>
      <h4>
        <KeyRound size={13} /> Account
      </h4>
      <p className="small">
        Ingelogd als <strong>{email}</strong>
      </p>
      <div className="field-row">
        <label>Huidig wachtwoord</label>
        <input className="input text" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" aria-label="Huidig wachtwoord" />
      </div>
      <div className="field-row">
        <label>Nieuw wachtwoord</label>
        <input className="input text" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={12} aria-label="Nieuw wachtwoord" />
      </div>
      <div className="mb-row">
        <button type="button" className="btn" disabled={!current || next.length < 12} onClick={() => void change()}>
          Wachtwoord wijzigen
        </button>
        <button type="button" className="btn" disabled={!current} onClick={() => void newCodes()}>
          Nieuwe herstelcodes
        </button>
      </div>
      {msg && <p className="small">{msg}</p>}
      <div className="mb-row">
        <button type="button" className="btn" onClick={() => void logout(false)} data-testid="logout">
          <LogOut size={13} /> Uitloggen
        </button>
        <button type="button" className="btn" onClick={() => void logout(true)}>
          Overal uitloggen
        </button>
      </div>
    </section>
  );
}

function VersionsSection() {
  const project = useProjectStore((s) => s.project);
  const [list, setList] = useState<{ id: string; savedAt: string }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    cloudVersions
      .list(project.id)
      .then(setList)
      .catch(() => setList([]));
  }, [project.id]);
  const restore = async (v: string) => {
    const ok = await askConfirm({ title: 'Versie terugzetten', message: `“${project.name}” wordt teruggezet naar de versie van ${when(v)}. De huidige versie blijft in de geschiedenis staan.`, confirmLabel: 'Terugzetten' });
    if (!ok) return;
    try {
      const ver = await cloudVersions.get(project.id, v);
      const { project: p } = validateProject(ver.project);
      const savedAt = await cloudSaveProject(p, { force: true, snapshot: true });
      useProjectStore.getState().loadProject({ ...p, updatedAt: savedAt }, { saved: true });
      useStatusStore.getState().setMessage(`Versie van ${when(v)} teruggezet.`);
      setList(await cloudVersions.list(project.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Terugzetten mislukt.');
    }
  };
  return (
    <section>
      <h4>
        <History size={13} /> Versiegeschiedenis van “{project.name}”
      </h4>
      <p className="muted small">Automatisch: elke 10 minuten werk een versie, de laatste 40 en daarnaast één per dag tot 30 dagen terug.</p>
      {list === null ? (
        <p className="muted small">Laden…</p>
      ) : list.length === 0 ? (
        <p className="muted small">Nog geen eerdere versies.</p>
      ) : (
        <ul className="version-list" data-testid="version-list">
          {list.map((v) => (
            <li key={v.id}>
              <span>{when(v.id)}</span>
              <button type="button" className="btn small" onClick={() => void restore(v.id)}>
                <RotateCcw size={12} /> Terugzetten
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="warn-note small">{error}</p>}
    </section>
  );
}

function TrashAndStorageSection() {
  const [trash, setTrash] = useState<{ key: string; name: string; deletedAt: string }[]>([]);
  const [info, setInfo] = useState<{ totalBytes: number; assetsBytes: number; versionsBytes: number } | null>(null);
  const [msg, setMsg] = useState('');
  const reload = () => {
    cloudTrash.list().then(setTrash).catch(() => setTrash([]));
    cloudStorageInfo().then(setInfo).catch(() => setInfo(null));
  };
  useEffect(reload, []);
  const restore = async (key: string, name: string) => {
    const r = await cloudTrash.restore(key);
    setMsg(`“${name}” is teruggezet${r.id.includes('-hersteld-') ? ' als kopie' : ''}. Open het via Openen.`);
    reload();
  };
  const cleanup = async () => {
    const keep = useProjectStore.getState().project.assets.map((a) => a.id);
    const dry = await cloudGc(keep, true);
    if (!dry.removed) return setMsg('Er is niets op te ruimen. Bestanden blijven bewaard zolang een project, versie, prullenbakitem of bibliotheekitem ernaar verwijst, en minstens 7 dagen.');
    const ok = await askConfirm({ title: 'Opruimen', message: `${dry.removed} bestand(en) (${mb(dry.bytes)}) worden door niets meer gebruikt en zijn ouder dan 7 dagen. Definitief verwijderen?`, confirmLabel: 'Verwijderen', danger: true });
    if (!ok) return;
    const r = await cloudGc(keep, false);
    setMsg(`${r.removed} bestand(en) verwijderd (${mb(r.bytes)}).`);
    reload();
  };
  return (
    <section>
      <h4>
        <Trash2 size={13} /> Prullenbak en opslag
      </h4>
      {trash.length === 0 ? (
        <p className="muted small">De prullenbak is leeg. Verwijderde projecten blijven 30 dagen terug te zetten.</p>
      ) : (
        <ul className="trash-list">
          {trash.map((t) => (
            <li key={t.key}>
              <span>
                {t.name} <span className="muted small">· verwijderd {when(t.deletedAt)}</span>
              </span>
              <button type="button" className="btn small" onClick={() => void restore(t.key, t.name)}>
                Terugzetten
              </button>
            </li>
          ))}
        </ul>
      )}
      {info && (
        <>
          <div className="storage-bar" aria-label="Opslaggebruik">
            <span style={{ width: `${Math.min(100, (info.totalBytes / LIMIT_BYTES) * 100)}%` }} />
          </div>
          <p className="small">
            {mb(info.totalBytes)} van 10 GB gebruikt (bestanden {mb(info.assetsBytes)}, versies {mb(info.versionsBytes)}).
          </p>
        </>
      )}
      <button type="button" className="btn small" onClick={() => void cleanup()}>
        Ongebruikte bestanden opruimen
      </button>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

function Panel() {
  const close = () => useUiStore.getState().setDialog(null);
  return (
    <Dialog title={isCloud() ? 'Account, opslag en back-up' : 'Opslag en back-up'} onClose={close} wide>
      <div className="account-grid">
        {isCloud() && <AccountSection />}
        <BackupSection />
        {isCloud() && <VersionsSection />}
        {isCloud() && <TrashAndStorageSection />}
      </div>
    </Dialog>
  );
}
