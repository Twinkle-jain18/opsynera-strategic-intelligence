import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileText, Mail, LogOut, Eye,
  Shield, Globe, AlertTriangle,
  ChevronLeft, ChevronRight, X, ExternalLink,
  Plus, Edit2, Trash2, Phone, MessageCircle, Save,
  Building2, Layers, Briefcase, Landmark, Monitor, Loader2
} from 'lucide-react';
import { collection, onSnapshot, query, orderBy, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useSiteData } from '../context/SiteDataContext';
import { useToast } from '../context/ToastContext';
import { services as defaultServices } from '../data/services';
import { industries as defaultIndustries } from '../data/industries';

const STATUS_STYLES = {
  New:         'bg-blue-100 text-blue-700',
  'In Review': 'bg-amber-100 text-amber-700',
  Reviewed:    'bg-amber-100 text-amber-700', // legacy support
  Responded:   'bg-purple-100 text-purple-700',
  Closed:      'bg-green-100 text-green-700',
};

const ICON_OPTIONS = ['Building2', 'Landmark', 'Monitor', 'Layers', 'Briefcase', 'Globe', 'Shield'];
const ICON_MAP = { Building2, Landmark, Monitor, Layers, Briefcase, Globe, Shield };
const SEEN_INQUIRIES_STORAGE_KEY = 'opsynera_admin_seen_inquiries';

const NAV_ITEMS = [
  { key: 'services',   label: 'Services',   Icon: FileText },
  { key: 'industries', label: 'Industries', Icon: Building2 },
  { key: 'contacts',   label: 'Responses',  Icon: Mail },
];

// ── Reusable Modal Shell ─────────────────────────────────────────
function Modal({ title, onClose, children, wide = false }) {
  return (
    <div
      className="fixed inset-0 z-[10001] flex items-center justify-center p-4"
      style={{ background: 'rgba(7,26,61,0.65)', backdropFilter: 'blur(6px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        transition={{ duration: 0.2 }}
        className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} overflow-hidden max-h-[90vh] flex flex-col`}
      >
        <div className="bg-[#071A3D] px-6 py-4 flex items-center justify-between flex-shrink-0">
          <h3 className="text-white font-bold text-sm">{title}</h3>
          <button onClick={onClose} className="text-white/60 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </motion.div>
    </div>
  );
}

// ── Delete Confirm Modal ─────────────────────────────────────────
function DeleteConfirm({ name, onConfirm, onClose }) {
  return (
    <Modal title="Confirm Delete" onClose={onClose}>
      <div className="p-6 space-y-5">
        <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl p-4">
          <AlertTriangle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-700">
            Delete <span className="font-bold">"{name}"</span>? This action cannot be undone.
          </p>
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">Cancel</button>
          <button onClick={onConfirm} className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-colors">Delete</button>
        </div>
      </div>
    </Modal>
  );
}

// ── Logout Warning Confirm Modal ──────────────────────────────────
function LogoutConfirm({ onConfirm, onClose }) {
  return (
    <Modal title="Confirm Sign Out" onClose={onClose}>
      <div className="p-6 space-y-5">
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-4">
          <AlertTriangle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#071A3D]">
              Are you sure you want to sign out?
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Signing out will end your Admin Panel session immediately, and any unsaved edits will be lost.
            </p>
          </div>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut size={15} />
            Sign Out
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════
//  SERVICES CRUD
// ═══════════════════════════════════════════════════════════════
function ServicesManager() {
  const { services, setServices, resetServices } = useSiteData();
  const { addToast } = useToast();
  const [editing, setEditing]     = useState(null);
  const [deleting, setDeleting]   = useState(null);
  const [isNew, setIsNew]         = useState(false);

  const blankService = {
    id: '', number: String(services.length + 1).padStart(2, '0'),
    title: '', shortDesc: '', offerings: [''], note: null,
  };

  const openEdit = (item) => { setEditing({ ...item, offerings: [...item.offerings] }); setIsNew(false); };
  const openNew  = () => { setEditing({ ...blankService }); setIsNew(true); };

  const handleSave = () => {
    if (!editing.title.trim()) return;
    if (isNew) {
      setServices((prev) => [...prev, { ...editing, id: editing.title.toLowerCase().replace(/\s+/g, '-'), number: String(prev.length + 1).padStart(2, '0') }]);
      addToast(`Service "${editing.title}" added successfully.`, 'success');
    } else {
      setServices((prev) => prev.map((s) => s.id === editing.id ? { ...editing } : s));
      addToast(`Service "${editing.title}" updated successfully.`, 'success');
    }
    setEditing(null);
  };

  const handleDelete = (id, title) => {
    setServices((prev) => prev.filter((s) => s.id !== id));
    addToast(`Service "${title}" has been deleted.`, 'warning');
    setDeleting(null);
  };

  const updateOffering = (idx, val) => {
    const arr = [...editing.offerings];
    arr[idx] = val;
    setEditing({ ...editing, offerings: arr });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500 font-medium">{services.length} services</p>
        <button onClick={openNew} className="flex items-center gap-1.5 bg-[#071A3D] text-white text-xs font-bold px-4 py-2 rounded-xl hover:bg-[#0B2450] transition-colors">
          <Plus size={13} /> Add Service
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="divide-y divide-slate-100">
          {services.map((svc) => (
            <div key={svc.id} className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-slate-50 transition-colors group">
              <div className="flex items-start gap-4 flex-1 min-w-0">
                <span className="text-xs font-black text-[#C49A6C] bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-lg flex-shrink-0 mt-0.5">{svc.number}</span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#071A3D] truncate">{svc.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{svc.shortDesc}</p>
                  <p className="text-[10px] text-slate-300 mt-0.5">{svc.offerings.length} offering{svc.offerings.length !== 1 ? 's' : ''}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => openEdit(svc)} className="p-1.5 rounded-lg text-slate-400 hover:text-[#071A3D] hover:bg-slate-100 transition-colors"><Edit2 size={13} /></button>
                <button onClick={() => setDeleting(svc)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Edit / Add Modal */}
      <AnimatePresence>
        {editing && (
          <Modal title={isNew ? 'Add New Service' : 'Edit Service'} onClose={() => setEditing(null)} wide>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Title *</label>
                  <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Service title" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Number</label>
                  <input value={editing.number} onChange={(e) => setEditing({ ...editing, number: e.target.value })} placeholder="01" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Short Description</label>
                <textarea value={editing.shortDesc} onChange={(e) => setEditing({ ...editing, shortDesc: e.target.value })} rows={3} placeholder="Brief description…" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D] resize-none" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-[#071A3D] uppercase tracking-wide">Offerings</label>
                  <button onClick={() => setEditing({ ...editing, offerings: [...editing.offerings, ''] })} className="text-[10px] font-bold text-[#C49A6C] hover:underline flex items-center gap-0.5"><Plus size={10} /> Add</button>
                </div>
                <div className="space-y-2">
                  {editing.offerings.map((o, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input value={o} onChange={(e) => updateOffering(idx, e.target.value)} placeholder={`Offering ${idx + 1}`} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]" />
                      <button onClick={() => setEditing({ ...editing, offerings: editing.offerings.filter((_, i) => i !== idx) })} className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"><Trash2 size={12} /></button>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Note (optional)</label>
                <input value={editing.note || ''} onChange={(e) => setEditing({ ...editing, note: e.target.value || null })} placeholder="Disclaimer or note…" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]" />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setEditing(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">Cancel</button>
                <button onClick={handleSave} disabled={!editing.title.trim()} className="flex-1 py-2.5 rounded-xl bg-[#071A3D] text-white text-sm font-bold hover:bg-[#0B2450] disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                  <Save size={13} /> {isNew ? 'Add Service' : 'Save Changes'}
                </button>
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* Delete Confirm */}
      <AnimatePresence>
        {deleting && <DeleteConfirm name={deleting.title} onConfirm={() => handleDelete(deleting.id, deleting.title)} onClose={() => setDeleting(null)} />}
      </AnimatePresence>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
//  INDUSTRIES CRUD
// ═══════════════════════════════════════════════════════════════
function IndustriesManager() {
  const { industries, setIndustries, resetIndustries } = useSiteData();
  const { addToast } = useToast();
  const [editing, setEditing]   = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [isNew, setIsNew]       = useState(false);

  const blankIndustry = { id: '', number: String(industries.length + 1).padStart(2, '0'), title: '', description: '', icon: 'Building2' };

  const openEdit = (item) => { setEditing({ ...item }); setIsNew(false); };
  const openNew  = () => { setEditing({ ...blankIndustry }); setIsNew(true); };

  const handleSave = () => {
    if (!editing.title.trim()) return;
    if (isNew) {
      setIndustries((prev) => [...prev, { ...editing, id: editing.title.toLowerCase().replace(/\s+/g, '-'), number: String(prev.length + 1).padStart(2, '0') }]);
      addToast(`Industry "${editing.title}" added successfully.`, 'success');
    } else {
      setIndustries((prev) => prev.map((i) => i.id === editing.id ? { ...editing } : i));
      addToast(`Industry "${editing.title}" updated successfully.`, 'success');
    }
    setEditing(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500 font-medium">{industries.length} industries</p>
        <button onClick={openNew} className="flex items-center gap-1.5 bg-[#071A3D] text-white text-xs font-bold px-4 py-2 rounded-xl hover:bg-[#0B2450] transition-colors">
          <Plus size={13} /> Add Industry
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="divide-y divide-slate-100">
          {industries.map((ind) => {
            const IconComp = ICON_MAP[ind.icon] || Building2;
            return (
              <div key={ind.id} className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-slate-50 transition-colors group">
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#071A3D]/8 border border-slate-200 flex items-center justify-center flex-shrink-0">
                    <IconComp size={16} className="text-[#071A3D]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black text-[#C49A6C]">{ind.number}</span>
                      <p className="text-sm font-bold text-[#071A3D] truncate">{ind.title}</p>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{ind.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button onClick={() => openEdit(ind)} className="p-1.5 rounded-lg text-slate-400 hover:text-[#071A3D] hover:bg-slate-100 transition-colors"><Edit2 size={13} /></button>
                  <button onClick={() => setDeleting(ind)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"><Trash2 size={13} /></button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {editing && (
          <Modal title={isNew ? 'Add Industry' : 'Edit Industry'} onClose={() => setEditing(null)} wide>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Title *</label>
                  <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Industry title" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Icon</label>
                  <select value={editing.icon} onChange={(e) => setEditing({ ...editing, icon: e.target.value })} className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D]">
                    {ICON_OPTIONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#071A3D] uppercase tracking-wide mb-1">Description</label>
                <textarea value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} rows={4} placeholder="Industry description…" className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-[#071A3D] focus:outline-none focus:ring-2 focus:ring-[#071A3D]/20 focus:border-[#071A3D] resize-none" />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setEditing(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">Cancel</button>
                <button onClick={handleSave} disabled={!editing.title.trim()} className="flex-1 py-2.5 rounded-xl bg-[#071A3D] text-white text-sm font-bold hover:bg-[#0B2450] disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                  <Save size={13} /> {isNew ? 'Add Industry' : 'Save Changes'}
                </button>
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleting && <DeleteConfirm name={deleting.title} onConfirm={() => {
          addToast(`Industry "${deleting.title}" has been deleted.`, 'warning');
          setIndustries((p) => p.filter((i) => i.id !== deleting.id));
          setDeleting(null);
        }} onClose={() => setDeleting(null)} />}
      </AnimatePresence>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
//  CONTACTS MANAGER (WhatsApp + Call)
// ═══════════════════════════════════════════════════════════════
function ContactsManager({ contacts, loading }) {
  const { addToast } = useToast();
  const [viewing, setViewing]     = useState(null);
  const [deleting, setDeleting]   = useState(null);
  const [adminNotesInput, setAdminNotesInput] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Sync admin notes input when viewing changes
  useEffect(() => {
    if (viewing) {
      setAdminNotesInput(viewing.adminNotes || '');
    }
  }, [viewing]);

  const updateStatus = async (id, status, name) => {
    try {
      await updateDoc(doc(db, 'inquiries', id), { status });
      addToast(`${name || 'Inquiry'}'s status marked as "${status}".`, 'info');
      if (viewing && viewing.id === id) {
        setViewing((prev) => ({ ...prev, status }));
      }
    } catch (err) {
      console.error('Error updating status in Firestore:', err);
      addToast('Failed to update status. Check permissions.', 'error');
    }
  };

  const handleDelete = async (id, name) => {
    try {
      await deleteDoc(doc(db, 'inquiries', id));
      addToast(`Inquiry from "${name || 'Client'}" deleted.`, 'warning');
      setDeleting(null);
      if (viewing && viewing.id === id) setViewing(null);
    } catch (err) {
      console.error('Error deleting inquiry in Firestore:', err);
      addToast('Failed to delete inquiry.', 'error');
    }
  };

  const handleSaveNotes = async () => {
    if (!viewing) return;
    setSavingNotes(true);
    try {
      await updateDoc(doc(db, 'inquiries', viewing.id), { adminNotes: adminNotesInput.trim() });
      addToast('Internal notes saved successfully.', 'success');
      setViewing((prev) => ({ ...prev, adminNotes: adminNotesInput.trim() }));
    } catch (err) {
      console.error('Error saving notes in Firestore:', err);
      addToast('Failed to save notes.', 'error');
    } finally {
      setSavingNotes(false);
    }
  };

  const waLink  = (phone, name) =>
    `https://wa.me/${phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Hello ${name}, this is Opsynera Strategic Intelligence Advisory. We received your inquiry and would like to follow up. How can we assist you?`)}`;

  const callLink = (phone) => `tel:${phone.replace(/\s/g, '')}`;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500 font-medium">
          {loading ? 'Connecting to Firestore...' : `${contacts.length} inquiries · ${contacts.filter((c) => c.status === 'New').length} new`}
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 size={24} className="animate-spin text-[#C49A6C]" />
            <span className="text-xs font-semibold">Loading inquiries from database...</span>
          </div>
        ) : contacts.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-center px-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
              <Mail size={22} />
            </div>
            <h4 className="text-sm font-bold text-[#071A3D] mb-1">No Client Inquiries Yet</h4>
            <p className="text-xs text-slate-400 max-w-sm leading-relaxed">
              New submissions from the website contact form will appear here in real-time.
            </p>
          </div>
        ) : (
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              {['Contact', 'Service', 'Phone', 'Pref.', 'Submitted', 'Status', 'Actions'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-[10px] font-black tracking-widest text-slate-500 uppercase whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {contacts.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-[#071A3D] flex items-center justify-center flex-shrink-0">
                      <span className="text-white text-[10px] font-black">{c.name[0]}</span>
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#071A3D] whitespace-nowrap">{c.name}</p>
                      <p className="text-[10px] text-slate-400 truncate max-w-[120px]">{c.company}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3.5 text-xs text-slate-600 max-w-[130px]">
                  <span className="line-clamp-2">{c.service}</span>
                </td>
                <td className="px-4 py-3.5 text-xs font-mono text-slate-600 whitespace-nowrap">{c.phone}</td>
                <td className="px-4 py-3.5">
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap ${
                    c.contactPref === 'WhatsApp' ? 'bg-green-100 text-green-700' :
                    c.contactPref === 'Phone' || c.contactPref === 'Phone Call' ? 'bg-blue-100 text-blue-700' :
                    'bg-slate-100 text-slate-600'
                  }`}>{c.contactPref}</span>
                </td>
                <td className="px-4 py-3.5 text-[10px] text-slate-400 font-mono whitespace-nowrap">{c.date}</td>
                <td className="px-4 py-3.5">
                  <select
                    value={c.status}
                    onChange={(e) => updateStatus(c.id, e.target.value, c.name)}
                    className={`text-[10px] font-bold px-2 py-1 rounded-full border-0 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#071A3D]/20 ${STATUS_STYLES[c.status] || 'bg-slate-100 text-slate-700'}`}
                  >
                    <option value="New">New</option>
                    <option value="In Review">In Review</option>
                    <option value="Responded">Responded</option>
                    <option value="Closed">Closed</option>
                  </select>
                </td>
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-1">
                    {/* WhatsApp */}
                    <a
                      href={waLink(c.phone, c.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Message on WhatsApp"
                      className="p-1.5 rounded-lg bg-green-50 text-green-600 hover:bg-green-100 transition-colors"
                    >
                      <MessageCircle size={13} />
                    </a>
                    {/* Call */}
                    <a
                      href={callLink(c.phone)}
                      title="Call"
                      className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                    >
                      <Phone size={13} />
                    </a>
                    {/* View */}
                    <button
                      onClick={() => setViewing(c)}
                      title="View details"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#071A3D] hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <Eye size={13} />
                    </button>
                    {/* Delete */}
                    <button
                      onClick={() => setDeleting(c)}
                      title="Delete from database"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </div>

      {/* Detail Modal with Description & Admin Notes */}
      <AnimatePresence>
        {viewing && (
          <Modal title={`Inquiry: ${viewing.name}`} onClose={() => setViewing(null)} wide={true}>
            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-100 text-xs">
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Client Name</span>
                  <span className="font-bold text-[#071A3D] text-sm">{viewing.name}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Organization</span>
                  <span className="font-bold text-[#071A3D] text-sm">{viewing.company}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Email Address</span>
                  <a href={`mailto:${viewing.email}`} className="text-blue-600 hover:underline font-semibold">{viewing.email}</a>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Phone Number</span>
                  <a href={callLink(viewing.phone)} className="text-blue-600 hover:underline font-mono font-semibold">{viewing.phone}</a>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Service Requested</span>
                  <span className="text-[#071A3D] font-semibold">{viewing.service}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Industry Sector</span>
                  <span className="text-[#071A3D] font-semibold">{viewing.industry}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Preferred Contact</span>
                  <span className="text-[#071A3D] font-semibold">{viewing.contactPref}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-400 uppercase tracking-wide block text-[10px]">Submission Time</span>
                  <span className="text-slate-600 font-mono">{viewing.date}</span>
                </div>
              </div>

              {/* Client Inquiry Description */}
              <div>
                <span className="font-bold text-slate-500 uppercase tracking-wider block text-[10px] mb-1.5">
                  Client Requirement Description:
                </span>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {viewing.description || 'No description provided.'}
                </div>
              </div>

              {/* Status Selector & Direct Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500">Status:</span>
                  <select
                    value={viewing.status}
                    onChange={(e) => updateStatus(viewing.id, e.target.value, viewing.name)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 cursor-pointer ${STATUS_STYLES[viewing.status] || 'bg-slate-100 text-slate-700'}`}
                  >
                    <option value="New">New</option>
                    <option value="In Review">In Review</option>
                    <option value="Responded">Responded</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>

                <div className="flex gap-2">
                  <a
                    href={waLink(viewing.phone, viewing.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl bg-green-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-green-700 transition-colors shadow-xs"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                  <a
                    href={callLink(viewing.phone)}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-blue-700 transition-colors shadow-xs"
                  >
                    <Phone size={14} /> Call
                  </a>
                </div>
              </div>

              {/* Admin Internal Notes (Saved to DB) */}
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    Internal Advisory Notes (Admin Only, Saved to Database):
                  </span>
                  <button
                    onClick={handleSaveNotes}
                    disabled={savingNotes}
                    className="text-xs font-bold text-[#071A3D] hover:text-[#C49A6C] flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Save size={13} /> {savingNotes ? 'Saving...' : 'Save Notes'}
                  </button>
                </div>
                <textarea
                  value={adminNotesInput}
                  onChange={(e) => setAdminNotesInput(e.target.value)}
                  placeholder="Record internal case notes, research assignments, or clearance tags..."
                  rows={3}
                  className="w-full p-3 rounded-xl border border-slate-200 text-xs text-slate-700 outline-none focus:border-[#071A3D] focus:ring-1 focus:ring-[#071A3D]/20 transition-all resize-none"
                />
              </div>

            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleting && (
          <DeleteConfirm
            name={deleting.name}
            onConfirm={() => handleDelete(deleting.id, deleting.name)}
            onClose={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
//  MAIN ADMIN PANEL
// ═══════════════════════════════════════════════════════════════
export default function AdminPanel({ onLogout, onViewSite }) {
  const { addToast } = useToast();
  const [activeTab, setActiveTab]               = useState('services');
  const [sidebarOpen, setSidebarOpen]           = useState(true);
  const [confirmLogout, setConfirmLogout]       = useState(false);
  const [inquiries, setInquiries]               = useState([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(true);
  const [seenInquiryIds, setSeenInquiryIds]     = useState(() => {
    try {
      const saved = localStorage.getItem(SEEN_INQUIRIES_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Live Firestore subscription to 'inquiries' so sidebar badge updates from any tab
  useEffect(() => {
    setInquiriesLoading(true);
    const q = query(collection(db, 'inquiries'), orderBy('submittedAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          let dateStr = 'Recent';
          if (data.submittedAt?.toDate) {
            dateStr = data.submittedAt.toDate().toLocaleString('en-GB', {
              day: '2-digit', month: 'short', year: 'numeric',
              hour: '2-digit', minute: '2-digit'
            });
          }
          return {
            id: docSnap.id,
            name: data.fullName || 'Anonymous',
            company: data.company || '—',
            service: data.service || '—',
            industry: data.industry || '—',
            phone: data.phone || '—',
            email: data.email || '—',
            description: data.description || '',
            contactPref: data.contactMethod || 'Email',
            date: dateStr,
            status: data.status || 'New',
            adminNotes: data.adminNotes || '',
          };
        });
        setInquiries(list);
        setInquiriesLoading(false);
      },
      (err) => {
        console.error('Error fetching inquiries from Firestore:', err);
        setInquiriesLoading(false);
        addToast('Failed to connect to Firestore inquiries collection.', 'error');
      }
    );
    return () => unsubscribe();
  }, [addToast]);

  // Mark incoming inquiries as seen once the admin opens the Responses tab
  useEffect(() => {
    if (activeTab !== 'contacts' || inquiriesLoading) return;
    const currentIds = inquiries.map((item) => item.id);
    if (currentIds.length === 0) return;

    setSeenInquiryIds((prev) => {
      const prevSet = new Set(prev);
      const hasUnseen = currentIds.some((id) => !prevSet.has(id));
      if (!hasUnseen) return prev;
      const merged = Array.from(new Set([...prev, ...currentIds])).slice(-500);
      try {
        localStorage.setItem(SEEN_INQUIRIES_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
      return merged;
    });
  }, [activeTab, inquiries, inquiriesLoading]);

  const seenSet = new Set(seenInquiryIds);
  const unseenResponsesCount = inquiries.filter(
    (c) => c.status === 'New' && !seenSet.has(c.id)
  ).length;

  return (
    <div className="fixed inset-0 z-[9998] flex bg-[#F5F7FA] overflow-hidden" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>

      {/* Sidebar Wrapper — allows middle edge collapse toggle to sit cleanly on the blue divider line */}
      <div className="relative flex-shrink-0 h-full z-20">
        <motion.aside
          animate={{ width: sidebarOpen ? 220 : 68 }}
          transition={{ duration: 0.25, ease: 'easeInOut' }}
          className="bg-[#071A3D] flex flex-col overflow-hidden h-full"
        >
          {/* Logo */}
          <div className="px-3.5 py-5 flex items-center gap-3 border-b border-white/10">
            <div className="w-9 h-9 rounded-xl bg-[#C49A6C]/20 border border-[#C49A6C]/30 flex items-center justify-center flex-shrink-0">
              <Shield size={18} className="text-[#C49A6C]" />
            </div>
            {sidebarOpen && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }}>
                <p className="text-[9px] font-black tracking-[0.2em] text-[#C49A6C] uppercase leading-none">Opsynera</p>
                <p className="text-white font-bold text-xs tracking-wide mt-0.5">Admin Panel</p>
              </motion.div>
            )}
          </div>

          {/* Nav */}
          <nav className="flex-1 py-4 space-y-1 px-2">
            {NAV_ITEMS.map(({ key, label, Icon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                title={!sidebarOpen ? label : undefined}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150 ${
                  activeTab === key ? 'bg-white/12 text-white' : 'text-white/50 hover:text-white/80 hover:bg-white/5'
                }`}
              >
                <Icon size={17} className="flex-shrink-0" />
                {sidebarOpen && <span className="text-sm font-semibold truncate">{label}</span>}

                {sidebarOpen && (
                  <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
                    {key === 'contacts' && unseenResponsesCount > 0 && (
                      <span
                        aria-label={`${unseenResponsesCount} new unseen responses`}
                        className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold flex items-center justify-center leading-none shadow-xs"
                      >
                        {unseenResponsesCount > 99 ? '99+' : unseenResponsesCount}
                      </span>
                    )}
                    {activeTab === key && <ChevronRight size={13} className="opacity-50" />}
                  </div>
                )}

                {!sidebarOpen && key === 'contacts' && unseenResponsesCount > 0 && (
                  <span
                    aria-label={`${unseenResponsesCount} new unseen responses`}
                    className="absolute top-1.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-extrabold flex items-center justify-center leading-none ring-2 ring-[#071A3D]"
                  >
                    {unseenResponsesCount > 99 ? '99+' : unseenResponsesCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Footer */}
          <div className="px-2 py-3 border-t border-white/10">
            <button
              onClick={() => setConfirmLogout(true)}
              title={!sidebarOpen ? 'Sign Out' : undefined}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-all cursor-pointer"
            >
              <LogOut size={17} className="flex-shrink-0" />
              {sidebarOpen && <span className="text-sm font-semibold">Sign Out</span>}
            </button>
          </div>
        </motion.aside>

        {/* Collapse / Open Toggle Centered on the Sidebar's Right Blue Edge */}
        <button
          type="button"
          onClick={() => setSidebarOpen((prev) => !prev)}
          title={sidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
          className="absolute top-1/2 right-0 -translate-y-1/2 translate-x-1/2 z-30 w-7 h-7 rounded-full bg-white text-[#071A3D] border border-slate-200 hover:border-[#C49A6C] hover:text-[#C49A6C] shadow-md flex items-center justify-center transition-all duration-150 hover:scale-110 cursor-pointer"
        >
          {sidebarOpen ? (
            <ChevronLeft size={15} strokeWidth={2.5} />
          ) : (
            <ChevronRight size={15} strokeWidth={2.5} />
          )}
        </button>
      </div>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between flex-shrink-0">
          <div>
            <h1 className="text-[#071A3D] font-extrabold text-base tracking-tight capitalize">
              {NAV_ITEMS.find((n) => n.key === activeTab)?.label || 'Admin'}
            </h1>
            <p className="text-xs text-slate-400 font-medium">Opsynera Strategic Intelligence • Admin Access</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onViewSite}
              className="flex items-center gap-1.5 text-xs font-semibold text-[#071A3D] border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <ExternalLink size={12} /> View Site
            </button>
            <div className="w-8 h-8 rounded-full bg-[#071A3D] flex items-center justify-center">
              <span className="text-white text-xs font-black">A</span>
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >
              {activeTab === 'services'   && <ServicesManager />}
              {activeTab === 'industries' && <IndustriesManager />}
              {activeTab === 'contacts'   && <ContactsManager contacts={inquiries} loading={inquiriesLoading} />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Custom Logout Confirmation Modal */}
      <AnimatePresence>
        {confirmLogout && (
          <LogoutConfirm
            onConfirm={() => {
              setConfirmLogout(false);
              onLogout();
            }}
            onClose={() => setConfirmLogout(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
