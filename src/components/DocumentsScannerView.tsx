import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Plus,
  ScanLine,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateFR, formatMAD } from '../utils/format.ts';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type {
  Customer,
  DocumentRecord,
  Product,
  Purchase,
  Sale,
  Supplier,
  UserProfile,
  Warehouse,
} from '../types/erp.ts';

interface DocumentsScannerViewProps {
  profile: UserProfile;
}

export const DocumentsScannerView: React.FC<DocumentsScannerViewProps> = ({ profile }) => {
  const canScan = profile.roleName === 'Administrateur' || profile.permissions.includes('documents.scan');
  const canDelete = profile.roleName === 'Administrateur' || profile.permissions.includes('documents.delete');

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Upload & Camera states
  const [uploadForm, setUploadForm] = useState({
    title: '',
    documentType: 'Facture',
    referenceNumber: '',
    documentDate: new Date().toISOString().slice(0, 10),
    supplierId: '',
    customerId: '',
    purchaseId: '',
    saleId: '',
  });
  const [uploading, setUploading] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Preview & OCR Validation states
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [ocrLoadingId, setOcrLoadingId] = useState<number | null>(null);
  const [validationDoc, setValidationDoc] = useState<DocumentRecord | null>(null);
  const [validationForm, setValidationForm] = useState<any | null>(null);
  const [validating, setValidating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (typeFilter !== 'all') qs.set('type', typeFilter);
      if (dateFilter) qs.set('date', dateFilter);

      const [dRes, pRes, suRes, cuRes, puRes, saRes, whRes] = await Promise.all([
        authFetch(`/api/documents?${qs.toString()}`),
        authFetch('/api/products'),
        authFetch('/api/suppliers'),
        authFetch('/api/customers'),
        authFetch('/api/purchases'),
        authFetch('/api/sales'),
        authFetch('/api/warehouses'),
      ]);
      const [dJ, pJ, suJ, cuJ, puJ, saJ, whJ] = await Promise.all([
        dRes.json(),
        pRes.json(),
        suRes.json(),
        cuRes.json(),
        puRes.json(),
        saRes.json(),
        whRes.json(),
      ]);
      if (!dRes.ok) throw new Error(dJ.error);
      setDocs(dJ.documents || []);
      setProducts(pJ.products || []);
      setSuppliers(suJ.suppliers || []);
      setCustomers(cuJ.customers || []);
      setPurchases(puJ.purchases || []);
      setSales(saJ.sales || []);
      setWarehouses(whJ.warehouses || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [typeFilter, dateFilter]);

  const uploadFile = async (file: File) => {
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', uploadForm.title || file.name);
      fd.append('documentType', uploadForm.documentType);
      if (uploadForm.referenceNumber) fd.append('referenceNumber', uploadForm.referenceNumber);
      if (uploadForm.documentDate) fd.append('documentDate', uploadForm.documentDate);
      if (uploadForm.supplierId) fd.append('supplierId', uploadForm.supplierId);
      if (uploadForm.customerId) fd.append('customerId', uploadForm.customerId);
      if (uploadForm.purchaseId) fd.append('purchaseId', uploadForm.purchaseId);
      if (uploadForm.saleId) fd.append('saleId', uploadForm.saleId);

      const res = await authFetch('/api/documents/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);

      setBanner(
        'Document enregistré en stockage sécurisé. Aucun stock ni montant n’a été modifié (en attente de votre validation).',
      );
      setUploadForm((prev) => ({ ...prev, title: '', referenceNumber: '' }));
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
      }, 100);
    } catch {
      setError("Impossible d'accéder à la caméra. Utilisez l'importation directe depuis votre appareil.");
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const capturePhoto = async () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 1280;
    canvas.height = videoRef.current.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    stopCamera();
    canvas.toBlob(
      async (blob) => {
        if (!blob) return;
        const file = new File([blob], `scan_camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
        await uploadFile(file);
      },
      'image/jpeg',
      0.92,
    );
  };

  const openPreview = async (doc: DocumentRecord) => {
    try {
      const res = await authFetch(doc.fileUrl);
      if (!res.ok) throw new Error('Impossible de charger le fichier');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setPreviewBlobUrl(url);
      setPreviewDoc(doc);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const closePreview = () => {
    if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    setPreviewBlobUrl(null);
    setPreviewDoc(null);
  };

  const downloadDocument = async (doc: DocumentRecord) => {
    try {
      const res = await authFetch(`${doc.fileUrl}?download=1`);
      if (!res.ok) throw new Error('Échec téléchargement');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const runGeminiOcr = async (doc: DocumentRecord) => {
    setOcrLoadingId(doc.id);
    setError('');
    try {
      const res = await authFetch(`/api/documents/${doc.id}/ocr`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);

      const ext = json.extraction;
      setValidationDoc(doc);
      setValidationForm({
        documentType: ext.documentType || doc.documentType,
        supplierId: ext.matchedSupplierId ? String(ext.matchedSupplierId) : '',
        supplierName: ext.supplierName || '',
        customerId: ext.matchedCustomerId ? String(ext.matchedCustomerId) : '',
        customerName: ext.customerName || '',
        invoiceNumber: ext.invoiceNumber || '',
        documentDate: ext.documentDate || new Date().toISOString().slice(0, 10),
        discountAmount: ext.discountAmount || 0,
        taxRate: ext.taxRate ?? 20,
        taxAmount: ext.taxAmount || 0,
        grandTotal: ext.grandTotal || 0,
        overallConfidence: ext.overallConfidence ?? 0.8,
        warnings: ext.warnings || [],
        notes: ext.notes || '',
        targetAction: ext.documentType === 'Facture' && ext.matchedCustomerId && !ext.matchedSupplierId ? 'sale' : 'purchase',
        warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
        purchaseStatus: 'Confirmé',
        saleStatus: 'Confirmée',
        items: (ext.items || []).map((it: any) => ({
          productName: it.productName || '',
          reference: it.reference || '',
          quantity: Number(it.quantity || 1),
          unitPrice: Number(it.unitPrice || 0),
          totalPrice: Number(it.totalPrice || 0),
          confidence: Number(it.confidence ?? 0.85),
          warning: it.warning || '',
          matchedProductId: it.matchedProductId ? String(it.matchedProductId) : '',
          createNewProduct: !it.matchedProductId,
        })),
      });
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setOcrLoadingId(null);
    }
  };

  const handleConfirmValidation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validationDoc || !validationForm) return;
    setValidating(true);
    setError('');
    try {
      const res = await authFetch(`/api/documents/${validationDoc.id}/validate`, {
        method: 'POST',
        body: JSON.stringify({
          ...validationForm,
          supplierId: validationForm.supplierId ? Number(validationForm.supplierId) : null,
          customerId: validationForm.customerId ? Number(validationForm.customerId) : null,
          warehouseId: validationForm.warehouseId ? Number(validationForm.warehouseId) : null,
          items: validationForm.items.map((it: any) => ({
            ...it,
            matchedProductId: it.matchedProductId ? Number(it.matchedProductId) : null,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unitPrice),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setValidationDoc(null);
      setValidationForm(null);
      setBanner(
        'Document validé avec succès ! La pièce commerciale correspondante a été créée et liée au document original.',
      );
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setValidating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await authFetch(`/api/documents/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDeleteTarget(null);
      setBanner('Document supprimé.');
      loadData();
    } catch (err: any) {
      setError(err.message);
      setDeleteTarget(null);
    }
  };

  const filteredDocs = docs.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.title.toLowerCase().includes(q) ||
      (d.referenceNumber || '').toLowerCase().includes(q) ||
      d.fileName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          DOCUMENTS & SCANNER IA
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Importez ou photographiez vos factures, BL et reçus. L’IA Gemini Vision extrait les lignes pour validation humaine avant tout impact sur le stock ou les finances.
        </p>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Upload & Camera Zone */}
      {canScan && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Numériser ou importer un document (JPG, JPEG, PNG, PDF)
            </h3>
            <span className="text-xs text-slate-500">
              Le téléversement seul ne modifie jamais le stock ni la comptabilité
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              value={uploadForm.title}
              onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })}
              placeholder="Titre du document (optionnel)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <select
              value={uploadForm.documentType}
              onChange={(e) => setUploadForm({ ...uploadForm, documentType: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {['Facture', 'Bon de livraison', 'Bon de commande', 'Reçu', 'Autre'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={uploadForm.supplierId}
              onChange={(e) => setUploadForm({ ...uploadForm, supplierId: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Rattacher un fournisseur (opt.)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.companyName}
                </option>
              ))}
            </select>
            <select
              value={uploadForm.customerId}
              onChange={(e) => setUploadForm({ ...uploadForm, customerId: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Rattacher un client (opt.)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName || c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <select
              value={uploadForm.purchaseId}
              onChange={(e) => setUploadForm({ ...uploadForm, purchaseId: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Associer à un achat existant (opt.)</option>
              {purchases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.purchaseNumber} — {p.supplierName}
                </option>
              ))}
            </select>
            <select
              value={uploadForm.saleId}
              onChange={(e) => setUploadForm({ ...uploadForm, saleId: e.target.value })}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Associer à une vente existante (opt.)</option>
              {sales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.invoiceNumber} — {s.customerName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">
              <Upload className="h-4 w-4" />
              <span>{uploading ? 'Téléversement...' : 'Importer fichier (JPG, PNG, PDF)'}</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                disabled={uploading}
                onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])}
                className="hidden"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50">
              <Camera className="h-4 w-4 text-teal-700" />
              <span>Photo smartphone</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={uploading}
                onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
            >
              <Camera className="h-4 w-4" />
              <span>Caméra directe</span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par titre, référence ou nom de fichier..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        >
          <option value="all">Tous types</option>
          {['Facture', 'Bon de livraison', 'Bon de commande', 'Reçu', 'Autre'].map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        />
      </div>

      {/* Documents Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Type & Réf.</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Tiers lié</th>
                <th className="px-4 py-3">Statut OCR IA</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Chargement des documents...
                  </td>
                </tr>
              ) : filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Aucun document archivé pour ces critères.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-teal-700" />
                        <div>
                          <div className="font-medium text-slate-900 dark:text-white">{d.title}</div>
                          <div className="text-xs text-slate-400">{d.fileName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold">{d.documentType}</div>
                      <div className="font-mono-num text-slate-500">{d.referenceNumber || '—'}</div>
                    </td>
                    <td className="px-4 py-3 font-mono-num text-xs">{formatDateFR(d.documentDate)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {d.supplierName || d.customerName || '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-semibold ${
                        d.ocrStatus === 'Validé'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : d.ocrStatus === 'Analysé'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {d.ocrStatus}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canScan && d.mimeType !== 'image/svg+xml' && (
                          <button
                            type="button"
                            disabled={ocrLoadingId === d.id}
                            onClick={() => runGeminiOcr(d)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            <ScanLine className="h-3.5 w-3.5" />
                            <span>{ocrLoadingId === d.id ? 'Analyse...' : 'Analyser IA'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          title="Prévisualiser"
                          onClick={() => openPreview(d)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Télécharger"
                          onClick={() => downloadDocument(d)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            title="Supprimer"
                            onClick={() => setDeleteTarget(d)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-4 text-white">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold">Capture photo du document</span>
              <button type="button" onClick={stopCamera}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <video ref={videoRef} playsInline muted className="w-full rounded-lg bg-black max-h-80 object-contain" />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={stopCamera}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={capturePhoto}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Camera className="h-4 w-4" />
                <span>Capturer et archiver</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewDoc && previewBlobUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white">{previewDoc.title}</h3>
                <div className="text-xs text-slate-500">
                  {previewDoc.documentType} · {previewDoc.fileName}
                </div>
              </div>
              <button type="button" onClick={closePreview}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex justify-center bg-slate-50 dark:bg-slate-950 rounded-lg p-3">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe src={previewBlobUrl} title={previewDoc.title} className="w-full h-[65vh] rounded" />
              ) : (
                <img
                  src={previewBlobUrl}
                  alt={previewDoc.title}
                  className="max-h-[65vh] object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gemini Vision OCR Extraction & Human Validation Form */}
      {validationDoc && validationForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-5xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  Extraction Gemini Vision · Confiance globale : {Math.round(validationForm.overallConfidence * 100)}%
                </div>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  Vérifier et valider les données extraites ({validationDoc.fileName})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setValidationDoc(null);
                  setValidationForm(null);
                }}
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            {validationForm.warnings?.length > 0 && (
              <div className="mt-4 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Avertissements de l’analyse IA (vérifiez ces champs) :</span>
                </div>
                {validationForm.warnings.map((w: string, i: number) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            <form onSubmit={handleConfirmValidation} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Action à exécuter après validation</label>
                  <select
                    value={validationForm.targetAction}
                    onChange={(e) => setValidationForm({ ...validationForm, targetAction: e.target.value })}
                    className="w-full rounded-lg border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-semibold"
                  >
                    <option value="purchase">Créer un Achat (Fournisseur)</option>
                    <option value="sale">Créer une Vente (Facture Client)</option>
                    <option value="attach_only">Archiver & lier uniquement</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Type de document</label>
                  <select
                    value={validationForm.documentType}
                    onChange={(e) => setValidationForm({ ...validationForm, documentType: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {['Facture', 'Bon de livraison', 'Bon de commande', 'Reçu', 'Autre'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">N° Document extrait</label>
                  <input
                    value={validationForm.invoiceNumber}
                    onChange={(e) => setValidationForm({ ...validationForm, invoiceNumber: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date du document</label>
                  <input
                    type="date"
                    value={validationForm.documentDate}
                    onChange={(e) => setValidationForm({ ...validationForm, documentDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {validationForm.targetAction === 'purchase' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        Fournisseur (détecté : {validationForm.supplierName || '—'})
                      </label>
                      <select
                        value={validationForm.supplierId}
                        onChange={(e) => setValidationForm({ ...validationForm, supplierId: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="">Créer nouveau : {validationForm.supplierName || 'Fournisseur'}</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.companyName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Statut de l’achat</label>
                      <select
                        value={validationForm.purchaseStatus}
                        onChange={(e) => setValidationForm({ ...validationForm, purchaseStatus: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="Confirmé">Confirmé (ajoute au stock)</option>
                        <option value="Reçu">Reçu (ajoute au stock)</option>
                        <option value="Brouillon">Brouillon (sans impact stock)</option>
                      </select>
                    </div>
                  </>
                )}

                {validationForm.targetAction === 'sale' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        Client (détecté : {validationForm.customerName || '—'})
                      </label>
                      <select
                        value={validationForm.customerId}
                        onChange={(e) => setValidationForm({ ...validationForm, customerId: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="">Créer nouveau : {validationForm.customerName || 'Client'}</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.companyName || c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Statut de la vente</label>
                      <select
                        value={validationForm.saleStatus}
                        onChange={(e) => setValidationForm({ ...validationForm, saleStatus: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="Confirmée">Confirmée (déduit du stock)</option>
                        <option value="Brouillon">Brouillon (sans impact stock)</option>
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">Entrepôt concerné</label>
                  <select
                    value={validationForm.warehouseId}
                    onChange={(e) => setValidationForm({ ...validationForm, warehouseId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Extracted Line Items Mapping */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Lignes extraites & correspondance catalogue</span>
                  <button
                    type="button"
                    onClick={() =>
                      setValidationForm((prev: any) => ({
                        ...prev,
                        items: [
                          ...prev.items,
                          {
                            productName: '',
                            reference: '',
                            quantity: 1,
                            unitPrice: 0,
                            confidence: 1,
                            matchedProductId: '',
                            createNewProduct: true,
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Ajouter ligne</span>
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto space-y-2">
                  {validationForm.items.map((it: any, idx: number) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                      <input
                        value={it.productName}
                        onChange={(e) => {
                          const copy = [...validationForm.items];
                          copy[idx].productName = e.target.value;
                          setValidationForm({ ...validationForm, items: copy });
                        }}
                        placeholder="Désignation extraite"
                        className="col-span-3 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                      />
                      <select
                        value={it.matchedProductId}
                        onChange={(e) => {
                          const copy = [...validationForm.items];
                          copy[idx].matchedProductId = e.target.value;
                          copy[idx].createNewProduct = !e.target.value;
                          setValidationForm({ ...validationForm, items: copy });
                        }}
                        className="col-span-4 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                      >
                        <option value="">+ Créer nouveau produit ({it.reference || 'AUTO'})</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} — {p.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={it.quantity}
                        onChange={(e) => {
                          const copy = [...validationForm.items];
                          copy[idx].quantity = Number(e.target.value);
                          setValidationForm({ ...validationForm, items: copy });
                        }}
                        className="col-span-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={it.unitPrice}
                        onChange={(e) => {
                          const copy = [...validationForm.items];
                          copy[idx].unitPrice = Number(e.target.value);
                          setValidationForm({ ...validationForm, items: copy });
                        }}
                        className="col-span-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setValidationForm((prev: any) => ({
                            ...prev,
                            items: prev.items.filter((_: any, i: number) => i !== idx),
                          }))
                        }
                        className="col-span-1 text-red-500 text-center"
                      >
                        <X className="h-4 w-4 mx-auto" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Remise (MAD)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={validationForm.discountAmount}
                    onChange={(e) => setValidationForm({ ...validationForm, discountAmount: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">TVA (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={validationForm.taxRate}
                    onChange={(e) => setValidationForm({ ...validationForm, taxRate: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Total lu sur document</label>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono-num font-bold">
                    {formatMAD(validationForm.grandTotal)}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setValidationDoc(null);
                    setValidationForm(null);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                >
                  Annuler (ne rien créer)
                </button>
                <button
                  type="submit"
                  disabled={validating}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{validating ? 'Création en cours...' : 'Valider et enregistrer l’opération'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer ce document ?"
        message={`Êtes-vous sûr de vouloir supprimer définitivement "${deleteTarget?.title}" ?`}
        confirmLabel="Supprimer"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
