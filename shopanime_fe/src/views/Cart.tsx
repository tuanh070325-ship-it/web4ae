import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPut } from '../lib/api';
import { formatUsd, getProductDiscountAmount, getProductFinalPrice, getProductImage, getProductOriginalPrice, getProductPath, hasProductDiscount, useProductPlaceholderImage } from '../lib/format';
import type { ApiResponse, CartItem } from '../lib/types';
import { trackEvent } from '../lib/analytics';

export function Cart() {
  const [items, setItems] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCart = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<ApiResponse<CartItem[]>>('/cart');
      setItems(response.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cart');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + getProductFinalPrice(item) * item.quantity, 0),
    [items],
  );
  const productSavings = useMemo(
    () => items.reduce((sum, item) => sum + getProductDiscountAmount(item) * item.quantity, 0),
    [items],
  );
  const totalQuantity = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [items],
  );

  const updateQuantity = useCallback(async (item: CartItem, quantity: number) => {
    const nextQuantity = Math.max(1, quantity);
    setItems((current) => current.map((currentItem) => (
      currentItem.cart_item_id === item.cart_item_id ? { ...currentItem, quantity: nextQuantity } : currentItem
    )));
    try {
      await apiPut(`/cart/items/${item.id}`, { quantity: nextQuantity });
      window.dispatchEvent(new Event('akibacore:cart-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cart');
      await loadCart();
    }
  }, [loadCart]);

  const removeItem = useCallback(async (item: CartItem) => {
    const previousItems = items;
    setItems((current) => current.filter((currentItem) => currentItem.cart_item_id !== item.cart_item_id));
    try {
      await apiDelete(`/cart/items/${item.id}`);
      window.dispatchEvent(new Event('akibacore:cart-updated'));
    } catch (err) {
      setItems(previousItems);
      setError(err instanceof Error ? err.message : 'Unable to update cart');
    }
  }, [items]);

  return (
    <div className="w-full bg-[#111216] min-h-[calc(100vh-72px)] py-10 px-4 sm:px-8 text-[#a0a5b1]">
      <div className="max-w-[1280px] mx-auto flex flex-col lg:flex-row gap-8 items-start">
        <div className="flex-1 w-full rounded-2xl border border-[#2e333d] bg-[#1a1b22] px-6 py-8 sm:px-8">
          <div className="flex items-center justify-between border-b border-[#2e333d] pb-5 mb-6">
            <h1 className="text-2xl font-bold text-white">
              Shopping Cart ({totalQuantity} {totalQuantity === 1 ? 'Item' : 'Items'})
            </h1>
            {items.length > 0 && (
              <Link to="/shop" className="text-xs font-bold uppercase tracking-wider text-[#e63946] hover:text-[#ff4d5a] transition-colors">
                Continue Shopping
              </Link>
            )}
          </div>

          {loading && <div className="py-16 text-center text-sm font-semibold text-[#a0a5b1]">Loading cart...</div>}
          {error && <div className="py-4 text-sm font-semibold text-red-400">{error}</div>}
          {!loading && items.length === 0 && (
            <div className="py-16 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-[#2e333d] bg-[#24262f] text-[#e63946]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <p className="text-white font-bold text-lg mb-2">Your cart is empty</p>
              <p className="text-sm text-[#a0a5b1] mb-6">Browse our manga catalog and add volumes to start your order.</p>
              <Link to="/shop" className="inline-flex bg-[#e63946] hover:bg-red-600 text-white px-6 py-3 rounded-lg font-bold text-sm transition-colors">
                Browse Catalog
              </Link>
            </div>
          )}

          {items.length > 0 && (
            <>
              <div className="hidden md:grid grid-cols-[96px_1fr_120px_132px_44px] gap-5 text-xs font-bold uppercase tracking-wider text-[#a0a5b1] border-b border-[#2e333d] pb-3 mb-4">
                <span>Image</span>
                <span>Title</span>
                <span>Unit Price</span>
                <span>Quantity</span>
                <span></span>
              </div>

              <div className="divide-y divide-[#2e333d]">
                {items.map((item) => (
                  <div key={item.cart_item_id} className="grid grid-cols-1 md:grid-cols-[96px_1fr_120px_132px_44px] gap-5 items-center py-5 first:pt-2 last:pb-2">
                    <Link
                      to={getProductPath(item)}
                      className="w-20 h-28 rounded-lg border border-[#2e333d] bg-[#24262f] p-1.5 flex-shrink-0 flex items-center justify-center overflow-hidden"
                    >
                      <img
                        src={getProductImage(item)}
                        onError={useProductPlaceholderImage}
                        alt={item.name}
                        className="w-full h-full object-contain"
                      />
                    </Link>

                    <div className="min-w-0 pr-2">
                      <Link to={getProductPath(item)} className="font-semibold text-[15px] leading-snug text-white hover:text-[#e63946] transition-colors line-clamp-2">
                        {item.name}
                      </Link>
                      {item.category_name && (
                        <div className="mt-1 text-xs text-[#a0a5b1]">{item.category_name}</div>
                      )}
                    </div>

                    <div className="font-bold text-white text-[15px]">
                      <div>{formatUsd(getProductFinalPrice(item))}</div>
                      {hasProductDiscount(item) && (
                        <div className="mt-0.5 text-xs font-medium text-zinc-500 line-through">
                          {formatUsd(getProductOriginalPrice(item))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center">
                      <div className="flex items-center rounded-lg border border-[#2e333d] bg-[#24262f]">
                        <button
                          type="button"
                          onClick={() => void updateQuantity(item, item.quantity - 1)}
                          className="px-3 py-1.5 text-[#a0a5b1] hover:text-white transition-colors font-bold"
                          aria-label="Decrease quantity"
                        >
                          -
                        </button>
                        <span className="w-8 text-center font-semibold text-white text-sm">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => void updateQuantity(item, item.quantity + 1)}
                          className="px-3 py-1.5 text-[#a0a5b1] hover:text-white transition-colors font-bold"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void removeItem(item)}
                        className="p-2 rounded-lg text-zinc-400 hover:text-[#e63946] hover:bg-[#24262f] transition-colors"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="w-full lg:w-[390px] rounded-2xl border border-[#2e333d] bg-[#1a1b22] px-6 py-8 flex flex-col justify-between">
          <div className="space-y-6">
            <h2 className="text-xl text-white font-bold tracking-wide">Order Summary</h2>

            <div className="space-y-3.5 text-[14px]">
              <div className="flex justify-between items-center">
                <span className="text-[#a0a5b1]">Subtotal</span>
                <span className="font-bold text-white">{formatUsd(subtotal)}</span>
              </div>
              {productSavings > 0 && (
                <div className="flex justify-between items-center text-[#ff8aa0]">
                  <span>Manga drop saved</span>
                  <span className="font-bold">-{formatUsd(productSavings)}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-[#a0a5b1]">Shipping</span>
                <span className="text-xs font-semibold text-[#a0a5b1]">
                  {items.length ? 'Calculated at checkout' : formatUsd(0)}
                </span>
              </div>
              <div className="flex justify-between items-center text-white border-t border-[#2e333d] pt-4">
                <span className="font-bold text-base text-white">Estimated Total</span>
                <span className="font-black text-xl text-white">{formatUsd(subtotal)}</span>
              </div>
            </div>

            <Link
              to="/checkout"
              onClick={() => trackEvent('checkout_started', { source: 'cart', quantity: items.length, revenue: subtotal })}
              className={`w-full font-bold py-3.5 px-4 rounded-lg transition-colors text-[15px] text-center block ${
                items.length
                  ? 'bg-[#e63946] hover:bg-red-600 text-white'
                  : 'bg-zinc-800 text-zinc-500 pointer-events-none'
              }`}
            >
              Proceed to Checkout
            </Link>

            <p className="text-xs text-zinc-400 pt-1">
              Supported payments: VietQR Bank Transfer &amp; Cash on Delivery (COD)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
