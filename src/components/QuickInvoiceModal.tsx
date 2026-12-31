import React from 'react';
import { Truck, X } from 'lucide-react';
import type { AppState, CustomerInvoice, SupplierSession } from '../types/accounting';
import { MOVEMENT_COLORS } from '../lib/movementColors';
import { SupplierBuyScreen } from './SupplierBuyScreen';

interface QuickInvoiceModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onUpdateState: (next: AppState) => void;
  onOpenSession?: (sess: SupplierSession) => void;
  onSendCustomer?: (target: {
    customerName: string;
    invoice?: CustomerInvoice | null;
    initialFormat?: 'text' | 'image';
  }) => void;
  onOpenQuickVoucher?: (partyName?: string, kind?: 'قبض' | 'صرف') => void;
  onPrint?: (title?: string) => void;
}

export const QuickInvoiceModal: React.FC<QuickInvoiceModalProps> = ({
  open,
  state,
  onClose,
  onUpdateState,
  onOpenSession,
  onSendCustomer,
  onOpenQuickVoucher,
  onPrint,
}) => {
  if (!open) return null;

  const theme = MOVEMENT_COLORS.invoice;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[95dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl ${theme.modalBorderClass}`}
      >
        <div className="flex justify-center bg-blue-700 pt-2 sm:hidden">
          <div className="h-1.5 w-12 rounded-full bg-white/40" />
        </div>

        {/* Unified Blue Header for Invoices */}
        <div className={`flex shrink-0 items-center justify-between gap-2 px-4 py-3 ${theme.headerBgClass}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white">
              <Truck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold sm:text-base">
                إدخال فاتورة بيع (مورد وتوزيع)
              </h3>
              <p className="text-[11px] text-blue-100">
                سجّل المورد والمشترين وسيتم الترحيل فوراً لكشوف الحساب
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-100/70 p-3 sm:p-4">
          <SupplierBuyScreen
            isModal
            state={state}
            onUpdateState={onUpdateState}
            onBackHome={onClose}
            onOpenSession={(sess) => {
              onClose();
              onOpenSession?.(sess);
            }}
            onSendCustomer={onSendCustomer}
            onOpenQuickVoucher={onOpenQuickVoucher}
            onPrint={onPrint}
          />
        </div>
      </div>
    </div>
  );
};
