export interface ApiResponse<T> {
  data: T;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedApiResponse<T> extends ApiResponse<T> {
  meta: PaginationMeta;
}

export interface ApiMutationResponse<T = unknown> {
  success?: boolean;
  message?: string;
  data?: T;
}

export type ApiNumber = number | string;

export interface Product {
  id: number;
  category_id: number | null;
  category_ids?: number[];
  secondary_category_ids?: number[];
  author_id?: number | null;
  publisher_id?: number | null;
  series_id?: number | null;
  name: string;
  slug?: string;
  isbn?: string | null;
  sku?: string | null;
  book_format?: string | null;
  original_price?: ApiNumber | null;
  discount_percent?: ApiNumber | null;
  price: ApiNumber;
  discount_price?: ApiNumber | null;
  discount_amount?: ApiNumber | null;
  has_discount?: boolean | 0 | 1 | null;
  shipping_fee?: ApiNumber | null;
  shipping_discount_percent?: ApiNumber | null;
  shipping_final_fee?: ApiNumber | null;
  stock_quantity: number;
  status?: string;
  image?: string | null;
  image_url?: string | null;
  description?: string | null;
  volume_number?: number | null;
  author?: string | null;
  author_name?: string | null;
  publisher_name?: string | null;
  category_name?: string | null;
  category_slug?: string | null;
  category_names?: string[];
  series_name?: string | null;
  series_slug?: string | null;
  series_status?: string | null;
  average_rating?: ApiNumber | null;
  review_count?: number | null;
  external_rating?: ApiNumber | null;
  external_rating_count?: number | null;
  external_rating_source?: string | null;
  sold_count?: number | null;
  view_count?: number | null;
  created_at?: string | null;
}

export interface Category {
  id: number;
  parent_id?: number | null;
  name: string;
  slug: string;
  description?: string | null;
  image_url?: string | null;
  sort_order?: number | null;
  status?: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface Author {
  id: number;
  name: string;
  slug?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  country?: string | null;
}

export type OrderStatus =
  | 'PENDING'
  | 'PENDING_PAYMENT'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'COMPLETED'
  | 'CANCELLED'
  | string;

export interface Order {
  id: number;
  user_id?: number;
  order_code?: string | null;
  receiver_name?: string | null;
  receiver_phone?: string | null;
  customer?: string | null;
  shipping_address_line?: string | null;
  shipping_ward?: string | null;
  shipping_district?: string | null;
  shipping_city?: string | null;
  shipping_province_code?: string | null;
  shipping_province_name?: string | null;
  shipping_district_code?: string | null;
  shipping_district_name?: string | null;
  shipping_ward_code?: string | null;
  shipping_ward_name?: string | null;
  shipping_method?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  order_access_token?: string | null;
  expires_at?: string | null;
  notes?: string | null;
  created_at?: string | null;
  date?: string | null;
  subtotal_amount?: ApiNumber | null;
  shipping_fee?: ApiNumber | null;
  final_amount?: ApiNumber | null;
  total_amount?: ApiNumber | null;
  total?: ApiNumber | null;
  order_items_count?: ApiNumber | null;
  order_product_count?: ApiNumber | null;
  order_preview_items?: OrderItem[];
  status: OrderStatus;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  product_name: string | null;
  product_image?: string | null;
  price: ApiNumber;
  quantity: number;
  subtotal: ApiNumber;
}

export interface OrderDetails extends Order {
  items: OrderItem[];
}

export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  status: string;
  role: string;
}

export interface AuthSession {
  user: User;
  token: string;
}

export interface CartItem extends Product {
  cart_item_id: number;
  quantity: number;
}

export interface WishlistItem extends Product {
  wishlist_item_id: number;
  added_at?: string | null;
}

export interface Address {
  id: number;
  user_id: number;
  receiver_name: string | null;
  receiver_phone: string | null;
  address_line: string | null;
  ward: string | null;
  district: string | null;
  city: string | null;
  country: string | null;
  postal_code: string | null;
  address_type: string | null;
  is_default: 0 | 1 | boolean;
}

export interface Post {
  id: number;
  user_id: number;
  username: string;
  avatar_url: string | null;
  content: string;
  status: string;
  like_count: number;
  comment_count: number;
  liked_by_me?: boolean | 0 | 1;
  comments?: PostComment[];
  created_at: string;
}

export interface PostComment {
  id: number;
  post_id: number;
  user_id: number;
  parent_id: number | null;
  username: string;
  avatar_url: string | null;
  content: string | null;
  status: string;
  created_at: string;
  updated_at?: string | null;
}

export interface Review {
  id: number;
  user_id: number;
  product_id: number;
  order_id: number | null;
  username: string;
  avatar_url: string | null;
  rating: number;
  comment: string | null;
  status: string;
  created_at: string;
}

export interface ProvinceOption {
  code: string;
  name: string;
  has_districts: boolean;
}

export interface DistrictOption {
  code: string;
  name: string;
}

export interface WardOption {
  code: string;
  name: string;
}

export interface SelectedLocation {
  province_code: string;
  province_name: string;
  district_code?: string;
  district_name?: string;
  ward_code: string;
  ward_name: string;
}
export interface PaymentInfo {
  order_id: number;
  order_code: string;
  bank_id: string;
  account_no: string;
  account_name: string;
  final_amount: number;
  order_paid_total: number;
  remaining_amount: number;
  memo: string;
  status: string;
  payment_status: string;
  payment_method: string;
  expires_at: string | null;
  emvco_payload: string | null;
  can_pay: boolean;
}

export interface PaymentStatusResponse {
  order_id: number;
  status: string;
  payment_status: string;
  final_amount: number;
  order_paid_total: number;
  remaining_amount: number;
  expires_at: string | null;
  can_pay: boolean;
}

export interface SePayPgCheckoutInit {
  checkout_url: string;
  fields: Record<string, string | number>;
  order_id: number;
  order_code: string;
  amount_vnd: number;
}

export interface AdminTestSePayInit {
  checkout_url: string;
  fields: Record<string, string | number>;
  invoice_number: string;
  amount: number;
  description: string;
}

export interface AdminTestSePayStatus {
  invoice_number: string;
  paid: boolean;
  gateway_status: string;
  amount: string | number | null;
}

export interface WalletDepositRecord {
  id: number;
  deposit_code: string;
  amount_vnd: number | string;
  gateway: string;
  gateway_status: string;
  status: string;
  description: string | null;
  credited_at: string | null;
  created_at: string;
}

export interface CustomerWalletResponse {
  balance_vnd: number;
  balance_usd: number;
  exchange_rate: number;
  deposits: WalletDepositRecord[];
}

export interface WalletDepositInit {
  checkout_url: string;
  fields: Record<string, string | number>;
  deposit_code: string;
  amount_vnd: number;
  description: string;
}

export interface AdminWalletDepositRow {
  id: number;
  user_id: number;
  deposit_code: string;
  amount_vnd: number | string;
  gateway: string;
  gateway_status: string;
  status: string;
  description: string | null;
  credited_at: string | null;
  created_at: string;
  updated_at: string;
  username: string;
  email: string;
  full_name: string | null;
  user_balance_vnd: number | string;
}

export interface AdminWalletAccountRow {
  id: number;
  username: string;
  email: string;
  full_name: string | null;
  role: string;
  status: string;
  wallet_balance_vnd: number | string;
  total_credited_vnd: number | string;
  total_deposits_count: number | string;
  completed_count: number | string;
  pending_count: number | string;
  last_deposit_at: string | null;
  last_credited_at: string | null;
}

export interface AdminWalletOverviewResponse {
  summary: {
    total_credited_vnd: number;
    total_credited_usd: number;
    total_wallet_balance_vnd: number;
    total_wallet_balance_usd: number;
    completed_count: number;
    pending_count: number;
    failed_or_cancelled_count: number;
    exchange_rate: number;
  };
  deposits: AdminWalletDepositRow[];
  accounts: AdminWalletAccountRow[];
}

export interface PaymentTransaction {
  id: number;
  order_id: number | null;
  gateway: string;
  transaction_code: string;
  amount: number | string;
  order_paid_total: number | string;
  content: string | null;
  bank_account: string | null;
  status: string;
  reconciliation_status: string;
  reconciliation_note: string | null;
  reconciled_by: number | null;
  reconciled_at: string | null;
  note: string | null;
  created_at: string;
}
export type ThemeMode = 'dark' | 'light' | 'system';

export interface PublicSettings {
  store_name?: string;
  store_hotline?: string;
  store_email?: string;
  store_address?: string;
  default_theme?: ThemeMode;
  maintenance_mode?: string;
  [key: string]: string | undefined;
}

export interface SystemSettingItem {
  setting_key: string;
  setting_value: string;
  setting_group: string;
  is_public: boolean;
  description: string | null;
  updated_at: string;
}

export interface SettingsAuditLog {
  id: number;
  admin_id: number;
  admin_username: string | null;
  setting_key: string;
  old_value: string | null;
  new_value: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface EnvSecurityStatus {
  vietqr_bank_id: string;
  vietqr_account_masked: string;
  vietqr_account_name: string;
  webhook_secret_configured: boolean;
  viettelpost_env_enabled: boolean;
}

export interface AdminSettingsResponse {
  settings: SystemSettingItem[];
  env_security_status: EnvSecurityStatus;
  audit_logs: SettingsAuditLog[];
  updated_keys?: string[];
}

export interface ForgotPasswordSessionResponse {
  rid: string;
  client_session_token: string;
  expires_at: string;
  expires_in_seconds: number;
  cooldown_seconds: number;
}

export interface VerifyResetCodeResponse {
  verified: boolean;
  reset_grant_token: string;
  expires_at: string;
}

export interface ValidateResetLinkResponse {
  valid: boolean;
  expires_at: string;
  remaining_seconds: number;
}

export interface CompletePasswordResetResponse {
  success: boolean;
  revoked_sessions: number;
  message: string;
}
