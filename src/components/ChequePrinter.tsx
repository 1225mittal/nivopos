import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  CheckCircle2,
  AlertCircle,
  X,
  Sliders,
  Building2,
  CreditCard,
  Calendar,
  FileText,
  DollarSign,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import {
  PurchaseBillRecord,
  Supplier,
  StoreBankAccount,
  ChequeCalibrationOffsets,
} from '../types';

interface ChequePrinterProps {
  isOpen: boolean;
  onClose: () => void;
  selectedBills: PurchaseBillRecord[];
  vendor: Supplier | null;
  bankAccounts: StoreBankAccount[];
  storeId: string;
  onPaymentSaved: () => void;
}

/**
 * Converts numbers to Indian currency words format (Lakhs, Crores)
 * e.g., 11005 -> "Eleven Thousand Five Rupees Only"
 */
export function numberToWordsIndian(num: number): string {
  if (isNaN(num) || num < 0) return '';
  if (num === 0) return 'Zero Rupees Only';

  const a = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const b = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  function convertTwoDigits(n: number): string {
    if (n < 20) return a[n];
    const tens = b[Math.floor(n / 10)];
    const units = a[n % 10];
    return units ? `${tens} ${units}` : tens;
  }

  function convertThreeDigits(n: number): string {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    if (hundred === 0) return convertTwoDigits(rest);
    const hundredStr = `${a[hundred]} Hundred`;
    if (rest === 0) return hundredStr;
    return `${hundredStr} ${convertTwoDigits(rest)}`;
  }

  const integerPart = Math.floor(num);
  const decimalPart = Math.round((num - integerPart) * 100);

  let remaining = integerPart;
  const parts: string[] = [];

  // Crores (>= 1,00,00,000)
  const crores = Math.floor(remaining / 10000000);
  if (crores > 0) {
    parts.push(`${convertThreeDigits(crores)} Crore`);
    remaining %= 10000000;
  }

  // Lakhs (>= 1,00,000)
  const lakhs = Math.floor(remaining / 100000);
  if (lakhs > 0) {
    parts.push(`${convertTwoDigits(lakhs)} Lakh`);
    remaining %= 100000;
  }

  // Thousands (>= 1,000)
  const thousands = Math.floor(remaining / 1000);
  if (thousands > 0) {
    parts.push(`${convertTwoDigits(thousands)} Thousand`);
    remaining %= 1000;
  }

  // Hundreds and tens
  if (remaining > 0) {
    parts.push(convertThreeDigits(remaining));
  }

  const rupeesStr = parts.join(' ').trim();
  const paiseStr = decimalPart > 0 ? `${convertTwoDigits(decimalPart)} Paise` : '';

  if (rupeesStr && paiseStr) {
    return `${rupeesStr} Rupees and ${paiseStr} Only`;
  } else if (rupeesStr) {
    return `${rupeesStr} Rupees Only`;
  } else if (paiseStr) {
    return `${paiseStr} Only`;
  }
  return 'Zero Rupees Only';
}

/**
 * Splits words into 2 lines for CTS-2010 cheque leaf printing
 */
function splitWordsIntoTwoLines(text: string, maxCharsLine1 = 45): { line1: string; line2: string } {
  if (!text) return { line1: '', line2: '' };
  if (text.length <= maxCharsLine1) return { line1: text, line2: '' };

  const words = text.split(' ');
  let line1 = '';
  let line2 = '';

  for (const word of words) {
    if ((line1 + ' ' + word).trim().length <= maxCharsLine1) {
      line1 = (line1 + ' ' + word).trim();
    } else {
      line2 = (line2 + ' ' + word).trim();
    }
  }

  return { line1, line2 };
}

export const ChequePrinter: React.FC<ChequePrinterProps> = ({
  isOpen,
  onClose,
  selectedBills,
  vendor,
  bankAccounts,
  storeId,
  onPaymentSaved,
}) => {
  // Total balance remaining from selected bills
  const totalBalanceDue = useMemo(() => {
    return selectedBills.reduce((acc, b) => {
      const remaining = Math.max(0, (b.grand_total || 0) - (b.paid_amount || 0));
      return acc + remaining;
    }, 0);
  }, [selectedBills]);

  // Form State
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [payeeName, setPayeeName] = useState<string>('');
  const [chequeDate, setChequeDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [chequeAmount, setChequeAmount] = useState<string>('');
  const [chequeNumber, setChequeNumber] = useState<string>('');
  // A/C PAYEE ONLY is ALWAYS true by default every time the modal opens
  const [isAcPayee, setIsAcPayee] = useState<boolean>(true);
  const [printedAt, setPrintedAt] = useState<string | null>(null);

  // Calibration State
  const [showCalibration, setShowCalibration] = useState<boolean>(false);
  const [calibration, setCalibration] = useState<ChequeCalibrationOffsets>({
    date_x: 0,
    date_y: 0,
    payee_x: 0,
    payee_y: 0,
    words_x: 0,
    words_y: 0,
    amount_x: 0,
    amount_y: 0,
    ac_payee_x: 0,
    ac_payee_y: 0,
  });
  const [isSavingCalibration, setIsSavingCalibration] = useState<boolean>(false);
  const [calibrationFeedback, setCalibrationFeedback] = useState<string | null>(null);

  // Payment Execution State
  const [isSavingPayment, setIsSavingPayment] = useState<boolean>(false);
  const [paymentSaved, setPaymentSaved] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Initialize form whenever modal opens or selectedBills change
  useEffect(() => {
    if (!isOpen) return;

    // Reset feedback & saved status
    setFeedback(null);
    setPaymentSaved(false);
    setPrintedAt(null);
    setIsAcPayee(true); // Mandatory: ALWAYS ON by default

    // Set Payee Name
    const initialPayee = vendor?.name || selectedBills[0]?.supplier_name || '';
    setPayeeName(initialPayee);

    // Set Cheque Date to today
    setChequeDate(new Date().toISOString().slice(0, 10));

    // Set Amount to total remaining balance
    const roundedBalance = Math.round(totalBalanceDue * 100) / 100;
    setChequeAmount(roundedBalance > 0 ? String(roundedBalance) : '');

    // Set Default Bank Account
    if (bankAccounts.length > 0) {
      const defaultAcc = bankAccounts.find((a) => a.is_default) || bankAccounts[0];
      setSelectedAccountId(defaultAcc.id);
      if (defaultAcc.calibration) {
        setCalibration({
          date_x: defaultAcc.calibration.date_x || 0,
          date_y: defaultAcc.calibration.date_y || 0,
          payee_x: defaultAcc.calibration.payee_x || 0,
          payee_y: defaultAcc.calibration.payee_y || 0,
          words_x: defaultAcc.calibration.words_x || 0,
          words_y: defaultAcc.calibration.words_y || 0,
          amount_x: defaultAcc.calibration.amount_x || 0,
          amount_y: defaultAcc.calibration.amount_y || 0,
          ac_payee_x: defaultAcc.calibration.ac_payee_x || 0,
          ac_payee_y: defaultAcc.calibration.ac_payee_y || 0,
        });
      } else {
        setCalibration({
          date_x: 0,
          date_y: 0,
          payee_x: 0,
          payee_y: 0,
          words_x: 0,
          words_y: 0,
          amount_x: 0,
          amount_y: 0,
          ac_payee_x: 0,
          ac_payee_y: 0,
        });
      }
    }
  }, [isOpen, selectedBills, vendor, bankAccounts, totalBalanceDue]);

  // When selected bank account changes, load its saved calibration offsets
  const handleBankChange = (accId: string) => {
    setSelectedAccountId(accId);
    const acc = bankAccounts.find((a) => a.id === accId);
    if (acc?.calibration) {
      setCalibration({
        date_x: acc.calibration.date_x || 0,
        date_y: acc.calibration.date_y || 0,
        payee_x: acc.calibration.payee_x || 0,
        payee_y: acc.calibration.payee_y || 0,
        words_x: acc.calibration.words_x || 0,
        words_y: acc.calibration.words_y || 0,
        amount_x: acc.calibration.amount_x || 0,
        amount_y: acc.calibration.amount_y || 0,
        ac_payee_x: acc.calibration.ac_payee_x || 0,
        ac_payee_y: acc.calibration.ac_payee_y || 0,
      });
    } else {
      setCalibration({
        date_x: 0,
        date_y: 0,
        payee_x: 0,
        payee_y: 0,
        words_x: 0,
        words_y: 0,
        amount_x: 0,
        amount_y: 0,
        ac_payee_x: 0,
        ac_payee_y: 0,
      });
    }
  };

  const selectedBank = useMemo(() => {
    return bankAccounts.find((a) => a.id === selectedAccountId);
  }, [bankAccounts, selectedAccountId]);

  // Numeric amount parsed
  const parsedAmount = parseFloat(chequeAmount) || 0;

  // Words live conversion
  const amountWords = useMemo(() => {
    if (parsedAmount <= 0) return '';
    return numberToWordsIndian(parsedAmount);
  }, [parsedAmount]);

  const { line1: wordsLine1, line2: wordsLine2 } = useMemo(() => {
    return splitWordsIntoTwoLines(amountWords, 38);
  }, [amountWords]);

  // Format Cheque Date into 8 spaced digits (DD MM YYYY)
  const dateDigits = useMemo(() => {
    if (!chequeDate) return ['', '', '', '', '', '', '', ''];
    // Format: YYYY-MM-DD
    const parts = chequeDate.split('-');
    if (parts.length === 3) {
      const dd = parts[2].padStart(2, '0');
      const mm = parts[1].padStart(2, '0');
      const yyyy = parts[0].padStart(4, '0');
      const combined = `${dd}${mm}${yyyy}`;
      return combined.split('').slice(0, 8);
    }
    return ['', '', '', '', '', '', '', ''];
  }, [chequeDate]);

  // Save Calibration Offsets to store_profiles.bank_accounts
  const saveCalibration = async () => {
    if (!selectedBank || !storeId) return;
    setIsSavingCalibration(true);
    setCalibrationFeedback(null);

    try {
      const updatedAccounts = bankAccounts.map((acc) => {
        if (acc.id === selectedBank.id) {
          return {
            ...acc,
            calibration: { ...calibration },
          };
        }
        return acc;
      });

      const { error } = await supabase
        .from('store_profiles')
        .update({ bank_accounts: updatedAccounts })
        .eq('id', storeId);

      if (error) throw error;
      setCalibrationFeedback(`Offsets saved for ${selectedBank.bank_name}!`);
      setTimeout(() => setCalibrationFeedback(null), 3000);
    } catch (err: any) {
      console.error('Failed to save calibration:', err);
      setCalibrationFeedback(`Failed to save: ${err.message}`);
    } finally {
      setIsSavingCalibration(false);
    }
  };

  // Print Cheque Leaf via #nivo-print-root React Portal
  const handlePrint = () => {
    const nowIso = new Date().toISOString();
    setPrintedAt(nowIso);
    window.print();
  };

  // Ensure any legacy body class is cleared on close/unmount
  useEffect(() => {
    if (!isOpen) {
      document.body.classList.remove('printing-cheque');
    }
    return () => {
      document.body.classList.remove('printing-cheque');
    };
  }, [isOpen]);

  // Confirm and Save Payment to database
  const handleSavePayment = async () => {
    if (paymentSaved) {
      setFeedback({
        type: 'error',
        message: 'This payment has already been saved. Close this window to finish.',
      });
      return;
    }

    if (!storeId) {
      setFeedback({ type: 'error', message: 'Store authentication error.' });
      return;
    }

    if (parsedAmount <= 0) {
      setFeedback({ type: 'error', message: 'Please enter a valid cheque amount greater than ₹0.' });
      return;
    }

    if (!payeeName.trim()) {
      setFeedback({ type: 'error', message: 'Payee name is required.' });
      return;
    }

    setIsSavingPayment(true);
    setFeedback(null);

    try {
      // 1. Distribute amount across selected bills to record settlements
      let remainingPayment = parsedAmount;
      const settledBills: Array<{ bill_id: string; invoice_number: string; settled_amount: number }> = [];
      const invoiceNumbers: string[] = [];

      for (const bill of selectedBills) {
        if (remainingPayment <= 0) break;
        const currentPaid = bill.paid_amount || 0;
        const billDue = Math.max(0, (bill.grand_total || 0) - currentPaid);
        const settleAmount = Math.min(remainingPayment, billDue > 0 ? billDue : remainingPayment);

        if (settleAmount > 0) {
          settledBills.push({
            bill_id: bill.id || '',
            invoice_number: bill.bill_number,
            settled_amount: Math.round(settleAmount * 100) / 100,
          });
          invoiceNumbers.push(bill.bill_number);
          remainingPayment -= settleAmount;
        }
      }

      // If no bills were selected or payment exceeds due bills, include all bill numbers
      const commaInvoices = invoiceNumbers.length > 0
        ? invoiceNumbers.join(', ')
        : selectedBills.map((b) => b.bill_number).join(', ');

      const bankLabel = selectedBank
        ? `${selectedBank.bank_name} - A/C …${selectedBank.account_number.slice(-4)}`
        : 'Bank Cheque';

      // 2. Insert into vendor_payments
      const paymentPayload: any = {
        store_id: storeId,
        supplier_id: vendor?.id || selectedBills[0]?.supplier_id || null,
        supplier_name: vendor?.name || selectedBills[0]?.supplier_name || payeeName.trim(),
        payee_name: payeeName.trim(),
        purchase_bill_id: selectedBills[0]?.id || null,
        bill_number: commaInvoices,
        amount: parsedAmount,
        payment_date: chequeDate,
        payment_mode: 'Cheque',
        bank_account_label: bankLabel,
        reference_number: chequeNumber.trim() ? `CHQ-${chequeNumber.trim()}` : null,
        cheque_number: chequeNumber.trim() || null,
        cheque_date: chequeDate,
        cheque_status: 'issued',
        is_ac_payee: isAcPayee,
        printed_at: printedAt || new Date().toISOString(),
        settled_bills: settledBills,
        notes: `CTS-2010 Cheque issued for Bill(s): ${commaInvoices}`,
        created_at: new Date().toISOString(),
      };

      const { error: paymentErr } = await supabase.from('vendor_payments').insert(paymentPayload);
      if (paymentErr) {
        // Fallback without newer json columns if database schema hasn't run migration
        delete paymentPayload.settled_bills;
        delete paymentPayload.cheque_status;
        delete paymentPayload.is_ac_payee;
        delete paymentPayload.printed_at;
        delete paymentPayload.cheque_number;
        delete paymentPayload.cheque_date;
        delete paymentPayload.payee_name;

        const { error: retryErr } = await supabase.from('vendor_payments').insert(paymentPayload);
        if (retryErr) throw retryErr;
      }

      // 3. Update settled status on each affected purchase bill
      for (const item of settledBills) {
        const matchingBill = selectedBills.find((b) => b.id === item.bill_id);
        if (matchingBill && matchingBill.id) {
          const newPaidAmount = Math.round(((matchingBill.paid_amount || 0) + item.settled_amount) * 100) / 100;
          const isFullyPaid = newPaidAmount >= (matchingBill.grand_total || 0);

          await supabase
            .from('purchase_bills')
            .update({
              paid_amount: newPaidAmount,
              paid_date: chequeDate,
              payment_status: isFullyPaid ? 'paid' : 'partial',
            })
            .eq('id', matchingBill.id)
            .eq('store_id', storeId);
        }
      }

      setPaymentSaved(true);
      setFeedback({
        type: 'success',
        message: `Cheque payment of ₹${parsedAmount.toLocaleString('en-IN')} recorded & settled successfully!`,
      });

      onPaymentSaved();
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error('Failed to save cheque payment:', err);
      setFeedback({
        type: 'error',
        message: `Failed to save payment: ${err.message}`,
      });
    } finally {
      setIsSavingPayment(false);
    }
  };

  if (!isOpen) return null;

  // Base coordinates for CTS-2010 cheque elements (in mm from top-left of 202mm x 92mm leaf)
  const baseCoords = {
    date: { x: 147, y: 11 },
    payee: { x: 34, y: 26 },
    wordsLine1: { x: 34, y: 36 },
    wordsLine2: { x: 22, y: 44 },
    amount: { x: 148, y: 42 },
    acPayee: { x: 16, y: 12 },
  };

  const cal = calibration;

  return (
    <>
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="w-full max-w-4xl max-h-[90dvh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
              {/* Pinned Modal Header */}
              <div className="shrink-0 px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#0F172A] flex items-center gap-2 flex-wrap">
                      <span>Print Cheque</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-50 text-[#4338CA] border border-indigo-200 font-bold">
                        202mm × 92mm Standard
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      CTS-2010 Cheque Leaf Calibration &amp; Printing
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Print Cheque Modal"
                  className="w-9 h-9 rounded-xl text-slate-500 hover:text-[#0F172A] hover:bg-slate-100 flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Modal Body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
                {feedback && (
                  <div
                    className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-medium ${
                      feedback.type === 'success'
                        ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                        : 'bg-rose-50 border-rose-200 text-rose-600'
                    }`}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}

                {/* Top Form Controls Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Bank Cheque Format Selector */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                      Bank Cheque Format
                    </label>
                    {bankAccounts.length > 0 ? (
                      <select
                        value={selectedAccountId}
                        onChange={(e) => handleBankChange(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                      >
                        {bankAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.bank_name} — {acc.account_number.slice(-4)} {acc.is_default ? '(Default)' : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800">
                        No bank saved in Store Setup — using standard CTS-2010 format.
                      </div>
                    )}
                  </div>

            {/* Cheque Date */}
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Cheque Date (DD/MM/YYYY)
              </label>
              <input
                type="date"
                value={chequeDate}
                onChange={(e) => setChequeDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            {/* Cheque Number */}
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Cheque Number (6 digits)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={chequeNumber}
                onChange={(e) => setChequeNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 000142"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            {/* Payee Name */}
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Payee Name (Printed on Cheque)
              </label>
              <input
                type="text"
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                placeholder="e.g. M/S HINDUSTAN UNILEVER LIMITED"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 uppercase focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>

            {/* Cheque Amount */}
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1 flex items-center justify-between">
                <span>Amount (₹)</span>
                {totalBalanceDue > 0 && (
                  <span className="text-[10px] text-slate-400 font-normal">
                    Due: ₹{totalBalanceDue.toLocaleString('en-IN')}
                  </span>
                )}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={chequeAmount}
                onChange={(e) => setChequeAmount(e.target.value)}
                placeholder="0.00"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#4338CA] focus:bg-white focus:outline-none focus:border-[#4338CA]"
              />
            </div>
          </div>

          {/* Amount in Words Live Banner */}
          <div className="px-4 py-2.5 bg-indigo-50/50 border border-indigo-100 rounded-xl flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#4338CA] px-2 py-0.5 bg-indigo-100 rounded-md">
                In Words
              </span>
              <span className="font-semibold text-slate-800 italic">
                {amountWords || 'Enter amount to convert to Indian numbering words…'}
              </span>
            </div>
            {/* A/C PAYEE ONLY Toggle */}
            <label className="flex items-center gap-2 cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={isAcPayee}
                onChange={(e) => setIsAcPayee(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#4338CA] focus:ring-[#4338CA] cursor-pointer"
              />
              <span className="text-xs font-bold text-slate-800">A/C PAYEE ONLY</span>
            </label>
          </div>

          {/* Vendor Bank Details Reference Bar */}
          {vendor && (vendor.bank_name || vendor.account_number || vendor.ifsc_code) && (
            <div className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                <Building2 className="w-4 h-4 text-slate-400" />
                <span className="font-bold text-slate-800">Vendor Bank Details:</span>
                <span>{vendor.bank_name || 'Bank'}</span>
                <span>•</span>
                <span>A/C: <strong className="font-mono text-slate-900">{vendor.account_number || '—'}</strong></span>
                <span>•</span>
                <span>IFSC: <strong className="font-mono text-slate-900">{vendor.ifsc_code || '—'}</strong></span>
              </div>
              <span className="text-[10px] text-slate-400">
                Auto-saved from supplier master
              </span>
            </div>
          )}

          {/* Collapsible Align Printer (mm) Panel */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCalibration(!showCalibration)}
              className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 transition-colors"
            >
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#4338CA]" />
                <span>Align Printer (mm) — Per-Bank Leaf Calibration</span>
                <span className="text-[10px] font-normal text-slate-500">
                  (Adjust offsets if your printer tray feeds slightly off-center)
                </span>
              </div>
              {showCalibration ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showCalibration && (
              <div className="p-4 bg-white border-t border-slate-200 space-y-4">
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Enter offsets in millimeters (±mm) to perfectly match your physical cheque leaf. Positive X moves text right; positive Y moves text down.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {/* Date Offset */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-600">
                      Date (X, Y mm)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.date_x ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, date_x: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="X"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Date X Offset (mm)"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.date_y ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, date_y: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="Y"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Date Y Offset (mm)"
                      />
                    </div>
                  </div>

                  {/* Payee Offset */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-600">
                      Payee (X, Y mm)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.payee_x ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, payee_x: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="X"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Payee X Offset (mm)"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.payee_y ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, payee_y: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="Y"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Payee Y Offset (mm)"
                      />
                    </div>
                  </div>

                  {/* Words Offset */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-600">
                      Words (X, Y mm)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.words_x ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, words_x: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="X"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Words X Offset (mm)"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.words_y ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, words_y: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="Y"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Words Y Offset (mm)"
                      />
                    </div>
                  </div>

                  {/* Amount Offset */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-600">
                      Amount (X, Y mm)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.amount_x ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, amount_x: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="X"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Amount X Offset (mm)"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.amount_y ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, amount_y: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="Y"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="Amount Y Offset (mm)"
                      />
                    </div>
                  </div>

                  {/* A/C Payee Offset */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-600">
                      A/C Payee (X, Y mm)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.ac_payee_x ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, ac_payee_x: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="X"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="A/C Payee X Offset (mm)"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(cal.ac_payee_y ?? 0)}
                        onChange={(e) =>
                          setCalibration((prev: ChequeCalibrationOffsets) => ({ ...prev, ac_payee_y: parseFloat(e.target.value) || 0 }))
                        }
                        placeholder="Y"
                        className="w-1/2 text-center bg-slate-50 border border-slate-200 rounded px-1 py-1 text-xs font-mono"
                        title="A/C Payee Y Offset (mm)"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[11px] font-medium text-[#0D9488]">
                    {calibrationFeedback || ''}
                  </span>
                  <button
                    type="button"
                    onClick={saveCalibration}
                    disabled={isSavingCalibration || !selectedBank}
                    className="px-3 py-1.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {isSavingCalibration ? 'Saving…' : `Save Offsets for ${selectedBank?.bank_name || 'Bank'}`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Cheque Visual Leaf Preview (Aspect ratio ~ 202mm x 92mm = 2.2:1) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700">
                Cheque Leaf Visual Preview
              </span>
              <span className="text-[11px] text-slate-400">
                Only the printed text elements will transfer onto your physical cheque leaf
              </span>
            </div>

            <div className="relative w-full aspect-[202/92] bg-[#FAFAF8] rounded-xl border border-slate-300 shadow-inner overflow-hidden select-none font-mono text-[#000000]">
              {/* Subtle Pre-printed Cheque Leaf Watermark & Guideline Mock */}
              <div className="absolute inset-0 pointer-events-none opacity-20 p-4 flex flex-col justify-between">
                <div className="flex justify-between items-start">
                  <div className="text-[10px] font-sans font-bold tracking-widest text-slate-400 uppercase">
                    {selectedBank?.bank_name || 'BANK CHEQUE LEAF'}
                  </div>
                  <div className="text-[9px] font-sans text-slate-400">
                    CTS-2010 • VALID FOR 3 MONTHS ONLY
                  </div>
                </div>
                <div className="text-center text-[11px] tracking-[6px] text-slate-400">
                  || 000142 || 110002005 || 000123 || 29
                </div>
              </div>

              {/* Printable Leaf Content Overlay (Matches #cheque-print-area coordinates) */}
              {/* A/C PAYEE ONLY Top-Left Crossing Lines */}
              {isAcPayee && (
                <div
                  className="absolute"
                  style={{
                    left: `${(baseCoords.acPayee.x + (cal.ac_payee_x || 0)) / 2.02}%`,
                    top: `${(baseCoords.acPayee.y + (cal.ac_payee_y || 0)) / 0.92}%`,
                  }}
                >
                  <div className="relative border-y-2 border-black py-0.5 px-2 -rotate-12">
                    <span className="text-[10px] font-extrabold tracking-wider text-black">
                      A/C PAYEE ONLY
                    </span>
                  </div>
                </div>
              )}

              {/* Cheque Date 8 Digit Boxes (Top Right) */}
              <div
                className="absolute flex items-center gap-1"
                style={{
                  left: `${(baseCoords.date.x + (cal.date_x || 0)) / 2.02}%`,
                  top: `${(baseCoords.date.y + (cal.date_y || 0)) / 0.92}%`,
                }}
              >
                {dateDigits.map((digit, idx) => (
                  <div
                    key={idx}
                    className="w-4 h-5 border border-slate-400/60 bg-white/60 flex items-center justify-center text-xs font-bold text-black"
                  >
                    {digit}
                  </div>
                ))}
              </div>

              {/* Payee Name */}
              <div
                className="absolute font-bold text-[11px] sm:text-xs uppercase tracking-wide text-black max-w-[78%] truncate leading-tight"
                style={{
                  left: `${(baseCoords.payee.x + (cal.payee_x || 0)) / 2.02}%`,
                  top: `${(baseCoords.payee.y + (cal.payee_y || 0)) / 0.92}%`,
                }}
              >
                {payeeName ? `*** ${payeeName.trim()} ***` : <span className="text-slate-300">*** PAYEE NAME ***</span>}
              </div>

              {/* Amount in Words Line 1 (bounded left of the rupee amount box) */}
              <div
                className="absolute font-semibold text-[11px] sm:text-xs leading-snug tracking-wide text-black max-w-[54%] truncate"
                style={{
                  left: `${(baseCoords.wordsLine1.x + (cal.words_x || 0)) / 2.02}%`,
                  top: `${(baseCoords.wordsLine1.y + (cal.words_y || 0)) / 0.92}%`,
                }}
              >
                {wordsLine1 ? `*** ${wordsLine1}` : <span className="text-slate-300">*** Amount in words line 1</span>}
              </div>

              {/* Amount in Words Line 2 (strictly bounded left of the 73.2% rupee amount box) */}
              <div
                className="absolute font-semibold text-[11px] sm:text-xs leading-snug tracking-wide text-black max-w-[58%] truncate"
                style={{
                  left: `${(baseCoords.wordsLine2.x + (cal.words_x || 0)) / 2.02}%`,
                  top: `${(baseCoords.wordsLine2.y + (cal.words_y || 0)) / 0.92}%`,
                }}
              >
                {wordsLine2 ? `${wordsLine2} ***` : wordsLine1 ? '***' : ''}
              </div>

              {/* Amount in Figures (Rupee Box) */}
              <div
                className="absolute font-bold text-xs sm:text-sm tracking-wide text-black bg-white/85 px-1.5 sm:px-2 py-0.5 border border-slate-400/60 whitespace-nowrap"
                style={{
                  left: `${(baseCoords.amount.x + (cal.amount_x || 0)) / 2.02}%`,
                  top: `${(baseCoords.amount.y + (cal.amount_y || 0)) / 0.92}%`,
                }}
              >
                {parsedAmount > 0 ? (
                  `₹ ${parsedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /-`
                ) : (
                  <span className="text-slate-300">₹ 0.00 /-</span>
                )}
              </div>
            </div>
          </div>

          {/* Settled Bills Breakdown Pills */}
          {selectedBills.length > 0 && (
            <div className="pt-2 border-t border-slate-200">
              <span className="text-[11px] font-bold text-slate-600 block mb-1.5">
                Settling {selectedBills.length} Selected Bill(s):
              </span>
              <div className="flex flex-wrap gap-2">
                {selectedBills.map((bill) => {
                  const remaining = Math.max(0, (bill.grand_total || 0) - (bill.paid_amount || 0));
                  return (
                    <div
                      key={bill.id || bill.bill_number}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center gap-1.5 font-mono"
                    >
                      <span className="font-bold text-slate-800">#{bill.bill_number}</span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-600">Total: ₹{(bill.grand_total || 0).toLocaleString('en-IN')}</span>
                      <span className="text-slate-400">•</span>
                      <span className="font-bold text-[#0D9488]">Due: ₹{remaining.toLocaleString('en-IN')}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

              {/* Pinned Modal Footer Actions Bar */}
              <div className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  {printedAt && (
                    <span className="flex items-center gap-1 text-[#0D9488] font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      Printed at {new Date(printedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 ml-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors"
                  >
                    Cancel
                  </button>

                  {/* Confirm & Save Payment */}
                  <button
                    type="button"
                    onClick={handleSavePayment}
                    disabled={isSavingPayment || paymentSaved || parsedAmount <= 0}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isSavingPayment ? 'Recording…' : paymentSaved ? 'Saved' : 'Confirm & Save Payment'}</span>
                  </button>

                  {/* Primary Print Cheque Button */}
                  <button
                    type="button"
                    onClick={handlePrint}
                    disabled={parsedAmount <= 0}
                    className="px-5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Cheque</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/*
        ACTUAL PRINT SHEET PORTAL (#nivo-print-root -> .cheque-print-sheet)
        Mounted directly under document.body and strictly hidden on screen via @media screen.
        Automatically removed when modal closes or unmounts.
      */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="nivo-print-root">
            <style>{`@page { size: 202mm 92mm; margin: 0; }`}</style>
            <div id="cheque-print-area" className="cheque-print-sheet print-only" aria-hidden="true">
              {/* A/C PAYEE ONLY */}
              {isAcPayee && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${baseCoords.acPayee.x + (cal.ac_payee_x || 0)}mm`,
                    top: `${baseCoords.acPayee.y + (cal.ac_payee_y || 0)}mm`,
                    transform: 'rotate(-12deg)',
                    borderTop: '1.5pt solid #000000',
                    borderBottom: '1.5pt solid #000000',
                    padding: '1mm 2mm',
                    fontFamily: "'Courier New', Courier, monospace",
                    fontWeight: 'bold',
                    fontSize: '10pt',
                    letterSpacing: '1pt',
                    color: '#000000',
                    whiteSpace: 'nowrap',
                  }}
                >
                  A/C PAYEE ONLY
                </div>
              )}

              {/* Date Digits (DD MM YYYY) */}
              <div
                style={{
                  position: 'absolute',
                  left: `${baseCoords.date.x + (cal.date_x || 0)}mm`,
                  top: `${baseCoords.date.y + (cal.date_y || 0)}mm`,
                  display: 'flex',
                  gap: '1.5mm',
                  fontFamily: "'Courier New', Courier, monospace",
                  fontWeight: 'bold',
                  fontSize: '11pt',
                  color: '#000000',
                }}
              >
                {dateDigits.map((digit, idx) => (
                  <span
                    key={idx}
                    style={{
                      display: 'inline-block',
                      width: '3.6mm',
                      textAlign: 'center',
                    }}
                  >
                    {digit}
                  </span>
                ))}
              </div>

              {/* Payee Name */}
              <div
                style={{
                  position: 'absolute',
                  left: `${baseCoords.payee.x + (cal.payee_x || 0)}mm`,
                  top: `${baseCoords.payee.y + (cal.payee_y || 0)}mm`,
                  fontFamily: "'Courier New', Courier, monospace",
                  fontWeight: 'bold',
                  fontSize: '11pt',
                  color: '#000000',
                  whiteSpace: 'nowrap',
                  textTransform: 'uppercase',
                }}
              >
                {payeeName ? `*** ${payeeName.trim()} ***` : ''}
              </div>

              {/* Words Line 1 */}
              <div
                style={{
                  position: 'absolute',
                  left: `${baseCoords.wordsLine1.x + (cal.words_x || 0)}mm`,
                  top: `${baseCoords.wordsLine1.y + (cal.words_y || 0)}mm`,
                  fontFamily: "'Courier New', Courier, monospace",
                  fontWeight: 'bold',
                  fontSize: '10.5pt',
                  color: '#000000',
                  whiteSpace: 'nowrap',
                }}
              >
                {wordsLine1 ? `*** ${wordsLine1}` : ''}
              </div>

              {/* Words Line 2 */}
              <div
                style={{
                  position: 'absolute',
                  left: `${baseCoords.wordsLine2.x + (cal.words_x || 0)}mm`,
                  top: `${baseCoords.wordsLine2.y + (cal.words_y || 0)}mm`,
                  fontFamily: "'Courier New', Courier, monospace",
                  fontWeight: 'bold',
                  fontSize: '10.5pt',
                  color: '#000000',
                  whiteSpace: 'nowrap',
                }}
              >
                {wordsLine2 ? `${wordsLine2} ***` : wordsLine1 ? '***' : ''}
              </div>

              {/* Amount in Figures */}
              <div
                style={{
                  position: 'absolute',
                  left: `${baseCoords.amount.x + (cal.amount_x || 0)}mm`,
                  top: `${baseCoords.amount.y + (cal.amount_y || 0)}mm`,
                  fontFamily: "'Courier New', Courier, monospace",
                  fontWeight: 'bold',
                  fontSize: '12pt',
                  letterSpacing: '0.5pt',
                  color: '#000000',
                  whiteSpace: 'nowrap',
                }}
              >
                {parsedAmount > 0
                  ? `₹ ${parsedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /-`
                  : ''}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
