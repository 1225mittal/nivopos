import React, { useState, useEffect } from 'react';
import {
  Store,
  QrCode,
  FileText,
  MapPin,
  User,
  Phone,
  Mail,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
  Upload,
  Image as ImageIcon,
  X,
  Landmark,
  Plus,
  Trash2,
  Edit2,
  Check,
  CreditCard,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { StoreProfile, StoreBankAccount } from '../types';
import { uploadToR2 } from '../lib/r2Upload';

interface StoreSettingsProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onProfileUpdated: (updated: StoreProfile) => void;
}

export const StoreSettings: React.FC<StoreSettingsProps> = ({
  currentUser,
  userProfile,
  onProfileUpdated,
}) => {
  const [businessName, setBusinessName] = useState(
    userProfile?.business_name || userProfile?.store_name || ''
  );
  const [fullName, setFullName] = useState(
    userProfile?.full_name || userProfile?.owner_name || ''
  );
  const [upiId, setUpiId] = useState(userProfile?.upi_id || '');
  const [gstin, setGstin] = useState(userProfile?.gstin || '');
  const [storeAddress, setStoreAddress] = useState(userProfile?.store_address || '');
  const [city, setCity] = useState(userProfile?.city || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [email, setEmail] = useState(userProfile?.email || '');
  const [logoUrl, setLogoUrl] = useState(userProfile?.logo_url || '');

  // Bank Accounts Management State
  const [bankAccounts, setBankAccounts] = useState<StoreBankAccount[]>(
    userProfile?.bank_accounts || []
  );
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankNameInput, setBankNameInput] = useState('');
  const [accHolderInput, setAccHolderInput] = useState('');
  const [accNumberInput, setAccNumberInput] = useState('');
  const [ifscInput, setIfscInput] = useState('');
  const [branchInput, setBranchInput] = useState('');
  const [isDefaultInput, setIsDefaultInput] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync state if userProfile prop changes
  useEffect(() => {
    if (userProfile) {
      setBusinessName(userProfile.business_name || userProfile.store_name || '');
      setFullName(userProfile.full_name || userProfile.owner_name || '');
      setUpiId(userProfile.upi_id || '');
      setGstin(userProfile.gstin || '');
      setStoreAddress(userProfile.store_address || '');
      setCity(userProfile.city || '');
      setPhone(userProfile.phone || '');
      setEmail(userProfile.email || '');
      setLogoUrl(userProfile.logo_url || '');
      if (userProfile.bank_accounts && Array.isArray(userProfile.bank_accounts)) {
        setBankAccounts(userProfile.bank_accounts);
      }
    }
  }, [userProfile]);

  // Fetch fresh store profile on mount if needed
  useEffect(() => {
    if (!currentUser?.id) return;
    const fetchFreshProfile = async () => {
      try {
        const { data } = await supabase
          .from('store_profiles')
          .select('bank_accounts')
          .eq('id', currentUser.id)
          .maybeSingle();
        if (data?.bank_accounts && Array.isArray(data.bank_accounts)) {
          setBankAccounts(data.bank_accounts);
        }
      } catch (e) {
        console.warn('[StoreSettings] fetchFreshProfile error:', e);
      }
    };
    fetchFreshProfile();
  }, [currentUser?.id]);

  // Bank Accounts CRUD Helpers
  const persistBankAccounts = async (updated: StoreBankAccount[]) => {
    setBankAccounts(updated);
    try {
      const { error } = await supabase
        .from('store_profiles')
        .update({ bank_accounts: updated })
        .eq('id', currentUser.id);

      if (error) {
        console.warn('[StoreSettings] bank_accounts update notice:', error.message);
      }
    } catch (e: any) {
      console.warn('[StoreSettings] bank_accounts update exception:', e.message);
    }

    if (userProfile) {
      const merged: StoreProfile = {
        ...userProfile,
        bank_accounts: updated,
      };
      onProfileUpdated(merged);
    }
  };

  const openAddBankModal = () => {
    setEditingBankId(null);
    setBankNameInput('');
    setAccHolderInput(fullName || businessName || '');
    setAccNumberInput('');
    setIfscInput('');
    setBranchInput('');
    setIsDefaultInput(bankAccounts.length === 0);
    setBankModalOpen(true);
  };

  const openEditBankModal = (account: StoreBankAccount) => {
    setEditingBankId(account.id);
    setBankNameInput(account.bank_name || '');
    setAccHolderInput(account.account_holder || '');
    setAccNumberInput(account.account_number || '');
    setIfscInput(account.ifsc_code || '');
    setBranchInput(account.branch || '');
    setIsDefaultInput(!!account.is_default);
    setBankModalOpen(true);
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankNameInput.trim() || !accNumberInput.trim() || !ifscInput.trim()) {
      alert('Please fill in Bank Name, Account Number, and IFSC Code');
      return;
    }

    setSavingBank(true);
    try {
      let updated: StoreBankAccount[];
      if (editingBankId) {
        updated = bankAccounts.map((acc) => {
          if (acc.id === editingBankId) {
            return {
              ...acc,
              bank_name: bankNameInput.trim(),
              account_holder: accHolderInput.trim() || businessName.trim(),
              account_number: accNumberInput.trim(),
              ifsc_code: ifscInput.trim().toUpperCase(),
              branch: branchInput.trim() || undefined,
              is_default: isDefaultInput,
            };
          }
          return isDefaultInput ? { ...acc, is_default: false } : acc;
        });
      } else {
        const newAcc: StoreBankAccount = {
          id: crypto.randomUUID(),
          bank_name: bankNameInput.trim(),
          account_holder: accHolderInput.trim() || businessName.trim(),
          account_number: accNumberInput.trim(),
          ifsc_code: ifscInput.trim().toUpperCase(),
          branch: branchInput.trim() || undefined,
          is_default: isDefaultInput || bankAccounts.length === 0,
        };
        const prev = isDefaultInput
          ? bankAccounts.map((a) => ({ ...a, is_default: false }))
          : bankAccounts;
        updated = [...prev, newAcc];
      }

      await persistBankAccounts(updated);
      setBankModalOpen(false);
      setSuccessMessage(
        editingBankId ? 'Bank account updated successfully!' : 'Bank account added successfully!'
      );
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err: any) {
      alert(`Failed to save bank account: ${err.message}`);
    } finally {
      setSavingBank(false);
    }
  };

  const handleDeleteBankAccount = async (id: string) => {
    const target = bankAccounts.find((a) => a.id === id);
    if (!target) return;
    if (!window.confirm(`Are you sure you want to delete account at ${target.bank_name}?`)) {
      return;
    }

    let updated = bankAccounts.filter((a) => a.id !== id);
    // If deleted account was default and others remain, make the first one default
    if (target.is_default && updated.length > 0) {
      updated[0] = { ...updated[0], is_default: true };
    }

    await persistBankAccounts(updated);
    setSuccessMessage('Bank account removed successfully.');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleSetDefaultBank = async (id: string) => {
    const updated = bankAccounts.map((a) => ({
      ...a,
      is_default: a.id === id,
    }));
    await persistBankAccounts(updated);
    setSuccessMessage('Default settlement bank account updated!');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Handle store logo upload to Cloudflare R2
  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingLogo(true);
    setErrorMessage(null);
    try {
      const { publicUrl, fileKey } = await uploadToR2({
        file,
        storeId: currentUser.id,
        folder: 'branding',
      });
      const resolved = publicUrl || fileKey;
      setLogoUrl(resolved);
      setSuccessMessage('Store logo uploaded directly to Cloudflare R2!');
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err: any) {
      console.error('[StoreSettings] Logo upload error:', err);
      setErrorMessage(err.message || 'Failed to upload logo to Cloudflare R2.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    if (!businessName.trim()) {
      setErrorMessage('Store/Business Name is required.');
      setSaving(false);
      return;
    }

    try {
      const updatePayload: any = {
        business_name: businessName.trim(),
        full_name: fullName.trim(),
        upi_id: upiId.trim(),
        gstin: gstin.trim().toUpperCase(),
        store_address: storeAddress.trim(),
        city: city.trim(),
        phone: phone.trim(),
        email: email.trim(),
        logo_url: logoUrl.trim() || null,
        bank_accounts: bankAccounts,
      };

      const { data, error } = await supabase
        .from('store_profiles')
        .update(updatePayload)
        .eq('id', currentUser.id)
        .select('*')
        .maybeSingle();

      if (error) {
        // Fallback if logo_url or bank_accounts column doesn't exist yet in store_profiles
        if (error.message?.includes('logo_url') || error.message?.includes('bank_accounts')) {
          delete updatePayload.logo_url;
          delete updatePayload.bank_accounts;
          await supabase
            .from('store_profiles')
            .update(updatePayload)
            .eq('id', currentUser.id);
        } else {
          throw error;
        }
      }

      const mergedProfile: StoreProfile = {
        ...(userProfile || { id: currentUser.id, role: 'owner', is_approved: true }),
        ...updatePayload,
        ...(data || {}),
        store_name: businessName.trim(),
        owner_name: fullName.trim(),
        logo_url: logoUrl.trim(),
      };

      onProfileUpdated(mergedProfile);
      setSuccessMessage('Store settings & UPI ID saved successfully! Active immediately on POS.');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      console.error('[StoreSettings] Error saving:', err);
      setErrorMessage(err.message || 'Failed to save store profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#0F172A]">Store Setup & UPI Configuration</h2>
            <p className="text-xs text-slate-500">
              Configure your store credentials, billing address, and merchant UPI ID for instant dynamic counter QR billing.
            </p>
          </div>
        </div>

        {/* Notices */}
        {successMessage && (
          <div className="mt-4 p-3 rounded-xl bg-teal-50 border border-teal-200 text-[#0D9488] text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}
        {errorMessage && (
          <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Main Settings Form */}
      <form onSubmit={handleSubmit} className="p-6 sm:p-8 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-6">
        {/* Store Logo & Branding (Cloudflare R2) */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-16 h-16 rounded-2xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
              {logoUrl ? (
                <img src={logoUrl} alt="Store Logo" className="w-full h-full object-contain p-1" />
              ) : (
                <ImageIcon className="w-6 h-6 text-slate-300" />
              )}
            </div>
            <div>
              <p className="text-xs font-bold text-[#0F172A]">Store Logo & Receipt Header</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Saved securely on Cloudflare R2 and printed on digital WhatsApp invoices & receipts.
              </p>
              {logoUrl && (
                <span className="inline-block mt-1 text-[10px] text-[#0D9488] font-semibold bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                  ✓ Synced to Cloudflare R2
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#4338CA] hover:bg-slate-50 shadow-xs transition-colors">
              {uploadingLogo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading to R2...</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>{logoUrl ? 'Change Logo' : 'Upload Logo'}</span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={handleLogoChange}
                disabled={uploadingLogo}
                className="hidden"
              />
            </label>
            {logoUrl && (
              <button
                type="button"
                onClick={() => setLogoUrl('')}
                className="p-2 rounded-xl bg-white border border-slate-200 text-rose-600 hover:bg-rose-50 text-xs transition-colors"
                title="Remove logo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Business Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Store / Business Name *
            </label>
            <div className="relative">
              <Store className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Sharma Super Mart"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">
              Printed on top of every tax invoice and thermal slip.
            </span>
          </div>

          {/* Owner Full Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Proprietor / Owner Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rajesh Sharma"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
          </div>
        </div>

        {/* UPI ID Configuration Box */}
        <div className="p-5 rounded-2xl bg-teal-50/60 border border-teal-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[#0D9488] font-bold text-xs uppercase tracking-wider">
              <QrCode className="w-4 h-4" />
              <span>Counter Dynamic UPI QR ID *</span>
            </div>
            <span className="text-[10px] font-mono text-teal-800 bg-teal-100 px-2 py-0.5 rounded border border-teal-200">
              Zero MDR • Direct Settlement
            </span>
          </div>

          <div>
            <input
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g. sharmamart@okaxis, 9876543210@paytm, or store@upi"
              className="w-full bg-white border border-teal-300 rounded-xl px-4 py-2.5 text-sm text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#0D9488] focus:ring-1 focus:ring-[#0D9488]"
            />
          </div>

          <div className="flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
            <Info className="w-3.5 h-3.5 text-[#0D9488] mt-0.5 shrink-0" />
            <span>
              Every counter bill will generate a scannable QR code matching{' '}
              <code className="text-teal-800 bg-white px-1.5 py-0.5 rounded border border-teal-200 font-mono text-[10px]">
                upi://pay?pa={upiId || '<your-upi-id>'}&amp;pn={encodeURIComponent(businessName || 'Store')}&amp;am=...&amp;cu=INR
              </code>
              . Customers scan using Google Pay, PhonePe, Paytm, or BHIM.
            </span>
          </div>
        </div>

        {/* GSTIN & City */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              GSTIN (GST Number)
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 07AAAAA0000A1Z5"
                maxLength={15}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 font-mono placeholder-slate-400 uppercase focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
            <span className="text-[10px] text-slate-500 mt-1 block">Optional for non-GST composite merchants.</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              City / State
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Delhi NCR / Jaipur / Bengaluru"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
          </div>
        </div>

        {/* Store Settlement Bank Accounts Section */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                <Landmark className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold text-[#0F172A] uppercase tracking-wider">
                    Store Bank Accounts
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-indigo-50 text-[#4338CA] border border-indigo-200">
                    {bankAccounts.length} {bankAccounts.length === 1 ? 'account' : 'accounts'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Saved settlement bank accounts for supplier payouts and counter POS card/UPI deposits
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={openAddBankModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold shadow-2xs transition-colors self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Bank Account</span>
            </button>
          </div>

          {/* Accounts List / Grid */}
          {bankAccounts.length === 0 ? (
            <div className="py-6 text-center space-y-2 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
              <Landmark className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-700">No Store Bank Accounts Saved</p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Add your business bank accounts to link payments on POS counter checkouts and wholesale vendor payouts.
              </p>
              <button
                type="button"
                onClick={openAddBankModal}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[#4338CA] text-xs font-bold hover:bg-slate-50 shadow-2xs mt-1"
              >
                <Plus className="w-3 h-3" />
                <span>Add First Account</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`p-4 rounded-xl border transition-all text-xs space-y-2.5 relative ${
                    acc.is_default
                      ? 'bg-teal-50/30 border-teal-300 ring-1 ring-teal-200 shadow-2xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[#0F172A] text-sm truncate">
                          {acc.bank_name}
                        </span>
                        {acc.is_default && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-teal-50 text-[#0D9488] border border-teal-200">
                            <Check className="w-2.5 h-2.5" />
                            Default
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-600 block mt-0.5 truncate">
                        Holder: <strong>{acc.account_holder}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditBankModal(acc)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        title="Edit Bank Account"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBankAccount(acc.id)}
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-nivo-rose transition-colors"
                        title="Delete Bank Account"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px] font-mono">
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans block uppercase font-bold">
                        A/C Number
                      </span>
                      <span className="text-slate-800 font-bold block">
                        ••••{acc.account_number.slice(-4)}
                      </span>
                      <span className="block text-[9px] text-slate-400 truncate" title={acc.account_number}>
                        {acc.account_number}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans block uppercase font-bold">
                        IFSC Code
                      </span>
                      <span className="text-[#0D9488] font-bold block">
                        {acc.ifsc_code}
                      </span>
                      {acc.branch && (
                        <span className="block text-[9px] text-slate-400 truncate">
                          {acc.branch}
                        </span>
                      )}
                    </div>
                  </div>

                  {!acc.is_default && (
                    <button
                      type="button"
                      onClick={() => handleSetDefaultBank(acc.id)}
                      className="w-full mt-1 py-1 rounded-lg bg-slate-50 hover:bg-teal-50 hover:text-[#0D9488] text-slate-600 border border-slate-200 text-[11px] font-bold transition-colors"
                    >
                      Set as Default
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Store Address */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
            Store Physical Address
          </label>
          <textarea
            rows={2}
            value={storeAddress}
            onChange={(e) => setStoreAddress(e.target.value)}
            placeholder="Shop Number, Building/Market, Street Address, Landmark..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA] resize-none"
          />
        </div>

        {/* Contact Info (Phone & Email) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Contact Phone
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 9876543210"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 font-mono placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Store Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="store@gmail.com"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white focus:ring-1 focus:ring-[#4338CA]"
              />
            </div>
          </div>
        </div>

        {/* Action Button: Primary #4338CA */}
        <div className="pt-4 border-t border-slate-200 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white font-bold text-xs uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Store Profile...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Store Setup & UPI</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Add / Edit Bank Account Modal */}
      {bankModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-800/40 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 my-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                  <Landmark className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {editingBankId ? 'Edit Bank Account' : 'Add Store Bank Account'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Settlement account for store vendor payouts and counter POS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBankModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBankAccount} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Bank Name *
                </label>
                <input
                  type="text"
                  required
                  value={bankNameInput}
                  onChange={(e) => setBankNameInput(e.target.value)}
                  placeholder="e.g. State Bank of India, HDFC, ICICI"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Account Holder Name *
                </label>
                <input
                  type="text"
                  required
                  value={accHolderInput}
                  onChange={(e) => setAccHolderInput(e.target.value)}
                  placeholder="e.g. Sharma Super Mart / Rajesh Sharma"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Account Number *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={accNumberInput}
                    onChange={(e) => setAccNumberInput(e.target.value)}
                    placeholder="e.g. 50200012345678"
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    IFSC Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={ifscInput}
                    onChange={(e) => setIfscInput(e.target.value.toUpperCase())}
                    placeholder="e.g. SBIN0001234"
                    maxLength={11}
                    className="w-full px-3 py-2 text-xs font-mono uppercase rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Branch Name (Optional)
                </label>
                <input
                  type="text"
                  value={branchInput}
                  onChange={(e) => setBranchInput(e.target.value)}
                  placeholder="e.g. Indiranagar Branch, Lucknow"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#4338CA] focus:ring-1 focus:ring-[#4338CA] text-slate-900"
                />
              </div>

              <div className="pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isDefaultInput}
                    onChange={(e) => setIsDefaultInput(e.target.checked)}
                    className="w-4 h-4 rounded text-[#4338CA] focus:ring-[#4338CA] border-slate-300"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    Set as default settlement bank account
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBankModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBank}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
                >
                  {savingBank && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingBankId ? 'Update Account' : 'Save Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
