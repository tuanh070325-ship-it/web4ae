import type { FormEvent} from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CreditCard } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import type { ApiMutationResponse, ApiResponse, CartItem, Product, SePayPgCheckoutInit } from '../lib/types';
import { OrderSummary } from '../components/checkout/OrderSummary';
import { LocationSelector } from '../components/checkout/LocationSelector';
import { VietQrPaymentModal } from '../components/checkout/VietQrPaymentModal';
import { submitSePayPgCheckoutForm } from '../lib/sepayPg';
import { useShippingFee } from '../lib/useShippingFee';
import { getProductFinalPrice } from '../lib/format';
import { trackEvent } from '../lib/analytics';

const BUY_NOW_CHECKOUT_KEY = 'akibacore.buyNowCheckout';

interface BuyNowCheckoutItem extends Product {
  cart_item_id: number;
  quantity: number;
}

export function Checkout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState<CartItem[]>([]);
  const [buyNowItem, setBuyNowItem] = useState<BuyNowCheckoutItem | null>(null);
  const [form, setForm] = useState({
    receiver_name: '',
    receiver_phone: '',
    shipping_address_line: '',
    shipping_ward: '',
    shipping_district: '',
    shipping_city: '',
    shipping_province_code: '',
    shipping_province_name: '',
    shipping_district_code: '',
    shipping_district_name: '',
    shipping_ward_code: '',
    shipping_ward_name: '',
    payment_method: 'VIETQR',
    notes: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<{ orderId: number; token?: string } | null>(null);
  const isBuyNowCheckout = new URLSearchParams(location.search).get('buyNow') === '1';
  const checkoutItems = buyNowItem ? [buyNowItem] : items;
  const { data: shippingData, loading: shippingLoading, error: shippingError } = useShippingFee({
    provinceCode: form.shipping_province_code,
    districtCode: form.shipping_district_code,
    wardCode: form.shipping_ward_code,
    paymentMethod: form.payment_method,
    items: checkoutItems.map((i) => ({ product_id: i.id, quantity: i.quantity })),
  });
  const checkoutSubtotal = checkoutItems.reduce((sum, item) => sum + getProductFinalPrice(item) * item.quantity, 0);
  const checkoutTotal = checkoutSubtotal + (shippingData?.shipping_fee ?? 0);

  useEffect(() => {
    if (isBuyNowCheckout) {
      const storedBuyNow = sessionStorage.getItem(BUY_NOW_CHECKOUT_KEY);
      if (!storedBuyNow) {
        setError('Buy now item is no longer available. Please choose the product again.');
        setBuyNowItem(null);
        return;
      }

      try {
        const parsed = JSON.parse(storedBuyNow) as { product?: Product; quantity?: number };
        if (!parsed.product?.id) {
          throw new Error('Invalid buy now item');
        }
        setBuyNowItem({
          ...parsed.product,
          cart_item_id: parsed.product.id,
          quantity: Math.max(1, Number(parsed.quantity || 1)),
        });
      } catch {
        sessionStorage.removeItem(BUY_NOW_CHECKOUT_KEY);
        setError('Buy now item is invalid. Please choose the product again.');
        setBuyNowItem(null);
      }
      return;
    }

    setBuyNowItem(null);
    apiGet<ApiResponse<CartItem[]>>('/cart')
      .then((response) => setItems(response.data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load cart'));
  }, [isBuyNowCheckout]);

  const updateField = useCallback((name: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [name]: value }));
  }, []);

  const placeOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (!shippingData?.quote_token || shippingLoading) {
        throw new Error('Please select your delivery address and wait for shipping calculation before placing the order.');
      }

      const response = await apiPost<ApiMutationResponse<{
        orderId: number;
        order_access_token: string;
      }>>('/orders/checkout', {
        ...form,
        shipping_method: 'STANDARD',
        quote_token: shippingData?.quote_token,
        items: buyNowItem ? [{ product_id: buyNowItem.id, quantity: buyNowItem.quantity }] : undefined,
      });
      if (buyNowItem) {
        sessionStorage.removeItem(BUY_NOW_CHECKOUT_KEY);
      } else {
        window.dispatchEvent(new Event('akibacore:cart-updated'));
      }
      for (const item of checkoutItems) {
        trackEvent('order_completed', {
          source: isBuyNowCheckout ? 'buy_now' : 'checkout',
          quantity: item.quantity,
          revenue: getProductFinalPrice(item) * item.quantity,
        }, { productId: item.id, orderId: response.data?.orderId });
      }
      trackEvent('order_completed', { source: 'checkout_total', quantity: checkoutItems.length, revenue: checkoutTotal }, { orderId: response.data?.orderId });
      if (form.payment_method === 'VIETQR' && response.data?.orderId) {
        if (!response.data.order_access_token) {
          throw new Error('Unable to retrieve the payment access token for this order.');
        }
        setCreatedOrder({ orderId: response.data.orderId, token: response.data.order_access_token });
      } else if (form.payment_method === 'SEPAY_PG' && response.data?.orderId) {
        if (!response.data.order_access_token) {
          throw new Error('Unable to retrieve the payment access token for this order.');
        }
        const initRes = await apiGet<ApiResponse<SePayPgCheckoutInit>>(
          `/payments/sepay-pg/${response.data.orderId}?token=${encodeURIComponent(response.data.order_access_token)}`,
        );
        submitSePayPgCheckoutForm(initRes.data, { openInPopup: true });
        navigate(`/orders/${response.data.orderId}?payment=pending`, { replace: true });
      } else {
        navigate('/orders', { replace: true, state: { orderId: response.data?.orderId } });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={placeOrder} className="w-full bg-[#111216] min-h-screen text-[#a0a5b1] font-sans pb-20">
      <div className="pt-8 pb-10 px-8 mx-auto max-w-[1200px]">
        <div className="flex items-center gap-2 mb-10">
          <span className="text-3xl font-black text-[#e63946]">Akiba</span>
          <span className="text-2xl font-bold tracking-tight text-white ml-2">Core Checkout</span>
        </div>

        <div className="flex bg-[#1a1b22] p-1.5 rounded-full mb-12">
          <div className="flex-1 text-center py-2.5 rounded-full bg-transparent border border-red-500 shadow-[0_0_15px_rgba(230,57,70,0.4)] text-white text-sm font-medium">
            Shipping Information
          </div>
          <div className="flex-1 text-center py-2.5 text-[#5e6677] text-sm font-medium">Payment Method</div>
          <div className="flex-1 text-center py-2.5 text-[#5e6677] text-sm font-medium">Order Confirmation</div>
        </div>

        <div className="flex flex-col lg:flex-row gap-8">
          <div className="flex-1 space-y-8">
            <div>
              <h2 className="text-2xl font-medium text-white mb-6">Shipping Information</h2>
              <div className="bg-[#1a1b22] p-8 rounded-xl border border-[#2e333d]">
                <div className="space-y-4">
                  <input required value={form.receiver_name} onChange={(event) => updateField('receiver_name', event.target.value)} type="text" placeholder="Full Name" className="w-full bg-[#24262f] border border-red-500/60 rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all" />
                  <input required value={form.receiver_phone} onChange={(event) => updateField('receiver_phone', event.target.value)} type="tel" placeholder="Phone Number" className="w-full bg-[#24262f] border border-red-500/60 rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all" />
                  <input required value={form.shipping_address_line} onChange={(event) => updateField('shipping_address_line', event.target.value)} type="text" placeholder="Address Line" className="w-full bg-[#24262f] border border-red-500/60 rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all" />
                  <LocationSelector
                    value={{
                      province_code: form.shipping_province_code,
                      province_name: form.shipping_province_name || form.shipping_city,
                      district_code: form.shipping_district_code,
                      district_name: form.shipping_district_name || form.shipping_district,
                      ward_code: form.shipping_ward_code,
                      ward_name: form.shipping_ward_name || form.shipping_ward,
                    }}
                    onChange={(loc) => {
                      setForm((current) => ({
                        ...current,
                        shipping_province_code: loc.province_code,
                        shipping_province_name: loc.province_name,
                        shipping_city: loc.province_name,
                        shipping_district_code: loc.district_code || '',
                        shipping_district_name: loc.district_name || '',
                        shipping_district: loc.district_name || '',
                        shipping_ward_code: loc.ward_code,
                        shipping_ward_name: loc.ward_name,
                        shipping_ward: loc.ward_name,
                      }));
                    }}
                    disabled={submitting}
                  />
                  <textarea value={form.notes} onChange={(event) => updateField('notes', event.target.value)} placeholder="Delivery notes" className="w-full min-h-24 bg-[#24262f] border border-[#2e333d] rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all" />
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-medium text-white mb-6">Payment Method</h2>
              <div className="bg-[#1a1b22] p-6 rounded-xl border border-[#2e333d] space-y-4">
                <label
                  onClick={() => updateField('payment_method', 'VIETQR')}
                  className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${
                    form.payment_method === 'VIETQR'
                      ? 'border-red-500/80 bg-red-500/10 shadow-[0_0_15px_rgba(230,57,70,0.15)]'
                      : 'border-[#2e333d] bg-[#24262f]/40 hover:border-gray-600'
                  }`}
                >
                  <div className={`w-4 h-4 rounded-full border flex justify-center items-center ${form.payment_method === 'VIETQR' ? 'border-red-500' : 'border-gray-500'}`}>
                    {form.payment_method === 'VIETQR' && <div className="w-2 h-2 rounded-full bg-red-500" />}
                  </div>
                  <div className="bg-white rounded-lg p-2 w-14 h-10 flex items-center justify-center shrink-0">
                    <span className="text-xs font-black tracking-tight text-blue-900">Viet<span className="text-red-600">QR</span></span>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-white">VietQR Bank Transfer (Auto-confirmed)</p>
                    <p className="text-xs text-gray-400 mt-0.5">Scan the QR code with your banking app for automatic payment confirmation</p>
                  </div>
                </label>

                <label
                  onClick={() => updateField('payment_method', 'SEPAY_PG')}
                  className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${
                    form.payment_method === 'SEPAY_PG'
                      ? 'border-red-500/80 bg-red-500/10 shadow-[0_0_15px_rgba(230,57,70,0.15)]'
                      : 'border-[#2e333d] bg-[#24262f]/40 hover:border-gray-600'
                  }`}
                >
                  <div className={`w-4 h-4 rounded-full border flex justify-center items-center ${form.payment_method === 'SEPAY_PG' ? 'border-red-500' : 'border-gray-500'}`}>
                    {form.payment_method === 'SEPAY_PG' && <div className="w-2 h-2 rounded-full bg-red-500" />}
                  </div>
                  <div className="bg-white rounded-lg p-2 w-14 h-10 flex items-center justify-center shrink-0">
                    <span className="text-xs font-black tracking-tight text-emerald-700">SePay</span>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-white">SePay Payment Gateway</p>
                    <p className="text-xs text-gray-400 mt-0.5">Redirect to SePay Checkout to pay securely via bank transfer</p>
                  </div>
                </label>

                <label
                  onClick={() => updateField('payment_method', 'COD')}
                  className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${
                    form.payment_method === 'COD'
                      ? 'border-red-500/80 bg-red-500/10 shadow-[0_0_15px_rgba(230,57,70,0.15)]'
                      : 'border-[#2e333d] bg-[#24262f]/40 hover:border-gray-600'
                  }`}
                >
                  <div className={`w-4 h-4 rounded-full border flex justify-center items-center ${form.payment_method === 'COD' ? 'border-red-500' : 'border-gray-500'}`}>
                    {form.payment_method === 'COD' && <div className="w-2 h-2 rounded-full bg-red-500" />}
                  </div>
                  <div className="bg-white rounded-lg p-2 w-14 h-10 flex items-center justify-center shrink-0">
                    <CreditCard className="text-black w-6 h-6" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-white">Cash on Delivery (COD)</p>
                    <p className="text-xs text-gray-400 mt-0.5">Pay in cash when the courier delivers your order</p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <OrderSummary
            items={checkoutItems}
            error={error}
            submitting={submitting}
            dynamicShippingFee={shippingData?.shipping_fee}
            shippingServiceName={shippingData?.service_name}
            shippingDeliveryDays={shippingData?.estimated_delivery}
            shippingLoading={shippingLoading}
            shippingQuoteError={shippingError}
            shippingQuoteReady={Boolean(shippingData?.quote_token)}
          />
        </div>
      </div>
      {createdOrder && (
        <VietQrPaymentModal
          orderId={createdOrder.orderId}
          orderAccessToken={createdOrder.token}
          onClose={() => navigate('/orders', { replace: true, state: { orderId: createdOrder.orderId } })}
          onSuccess={() => navigate('/orders', { replace: true, state: { orderId: createdOrder.orderId } })}
        />
      )}
    </form>
  );
}
