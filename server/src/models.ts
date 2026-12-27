import mongoose, { Schema, type Model } from 'mongoose';
import { DIET_VALUES, type Diet, type OrderStatus } from './types.js';

// ===== 1. User =====
export interface IUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEval: boolean;
  createdAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    passwordSalt: { type: String, required: true },
    address: { type: String, required: true },
    city: { type: String, required: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    diet: { type: String, enum: DIET_VALUES, required: true, default: 'veg' },
    allergens: { type: [String], default: [] },
    defaultBudget: { type: Number, required: true, default: 500 },
    isEval: { type: Boolean, default: false },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);

// ===== 2. Session (with TTL index on expiresAt) =====
export interface ISession {
  tokenHash: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
}

const SessionSchema = new Schema<ISession>(
  {
    tokenHash: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false }
);
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ===== 3. Restaurant (preserves IDs R001-R120) =====
export interface IRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

const RestaurantSchema = new Schema<IRestaurant>(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    city: { type: String, required: true, index: true },
    cuisine: { type: String, required: true, index: true },
    description: { type: String, required: true, default: '' },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    rating: { type: Number, required: true },
    openHours: { type: String, required: true },
    isOpen: { type: Boolean, required: true, default: true },
    priceBand: { type: Number, required: true, default: 2 },
  },
  { versionKey: false }
);
RestaurantSchema.index({ city: 1, cuisine: 1, isOpen: -1, rating: -1 });

// ===== 4. Dish (preserves IDs D0001-D3000) =====
export interface IDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

const DishSchema = new Schema<IDish>(
  {
    id: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    vegType: { type: String, enum: ['veg', 'egg', 'nonveg'], required: true },
    jainFriendly: { type: Boolean, required: true, default: false },
    spiceLevel: { type: Number, required: true, default: 0 },
    allergens: { type: [String], default: [] },
    price: { type: Number, required: true },
    prepMinutes: { type: Number, required: true },
    rating: { type: Number, required: true },
  },
  { versionKey: false }
);
DishSchema.index({ vegType: 1, jainFriendly: 1 });
DishSchema.index({ restaurantId: 1, rating: -1, price: 1 });

// ===== 5. CartItem =====
export interface ICartItem {
  userId: string;
  dishId: string;
  quantity: number;
  addedAt: Date;
}

const CartItemSchema = new Schema<ICartItem>(
  {
    userId: { type: String, required: true, index: true },
    dishId: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    addedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
CartItemSchema.index({ userId: 1, dishId: 1 }, { unique: true });

// ===== 6. OrderConfirmation =====
export interface IOrderConfirmation {
  confirmationId: string;
  userId: string;
  cartHash: string;
  subtotal: number;
  total: number;
  requiresHighValueConfirmation: boolean;
  deliveryAddress: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

const OrderConfirmationSchema = new Schema<IOrderConfirmation>(
  {
    confirmationId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    cartHash: { type: String, required: true },
    subtotal: { type: Number, required: true },
    total: { type: Number, required: true },
    requiresHighValueConfirmation: { type: Boolean, default: false },
    deliveryAddress: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { versionKey: false }
);
// Keep expired records for 1 hour so place_order can return CONFIRMATION_EXPIRED instead of INVALID_CONFIRMATION_ID
OrderConfirmationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

// ===== 7. Order =====
export interface IOrderItemSnapshot {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface IOrderStatusHistoryEntry {
  status: OrderStatus;
  at: string;
  note?: string;
}

export interface IOrder {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  items: IOrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  gst: number;
  total: number;
  deliveryAddress: string;
  city: string;
  etaMinutes: number;
  statusHistory: IOrderStatusHistoryEntry[];
  confirmationId: string;
  createdAt: Date;
  updatedAt: Date;
}

const OrderItemSnapshotSchema = new Schema<IOrderItemSnapshot>(
  {
    dish_id: { type: String, required: true },
    restaurant_id: { type: String, required: true },
    restaurant_name: { type: String, required: true },
    name: { type: String, required: true },
    veg_type: { type: String, enum: ['veg', 'egg', 'nonveg'], required: true },
    jain_friendly: { type: Boolean, required: true },
    spice_level: { type: Number, required: true },
    allergens: { type: [String], default: [] },
    unit_price: { type: Number, required: true },
    quantity: { type: Number, required: true },
    line_total: { type: Number, required: true },
    prep_minutes: { type: Number, required: true },
  },
  { _id: false }
);

const OrderStatusHistorySchema = new Schema<IOrderStatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
      required: true,
    },
    at: { type: String, required: true },
    note: { type: String },
  },
  { _id: false }
);

const OrderSchema = new Schema<IOrder>(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    status: {
      type: String,
      enum: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
      required: true,
    },
    items: { type: [OrderItemSnapshotSchema], default: [] },
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, required: true },
    platformFee: { type: Number, required: true },
    gst: { type: Number, required: true },
    total: { type: Number, required: true },
    deliveryAddress: { type: String, required: true },
    city: { type: String, required: true },
    etaMinutes: { type: Number, required: true },
    statusHistory: { type: [OrderStatusHistorySchema], default: [] },
    confirmationId: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
OrderSchema.index({ userId: 1, createdAt: -1 });

// ===== 8. Conversation =====
export interface IConversation {
  id: string;
  userId: string;
  title: string;
  state: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    id: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true },
    title: { type: String, required: true },
    state: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, required: true, default: () => new Date() },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
ConversationSchema.index({ userId: 1, updatedAt: -1 });

// ===== 9. Message =====
export interface IMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolTrace: unknown[];
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const MessageSchema = new Schema<IMessage>(
  {
    id: { type: String, required: true, unique: true, index: true },
    conversationId: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant', 'system'], required: true },
    content: { type: String, required: true },
    toolTrace: { type: [Schema.Types.Mixed] as unknown as Schema.Types.Mixed[], default: [] },
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
MessageSchema.index({ conversationId: 1, createdAt: 1 });

// ===== 10. GroupOrder =====
export interface IGroupOrder {
  code: string;
  hostUserId: string;
  restaurantId: string;
  restaurantName: string;
  title: string;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  createdAt: Date;
}

const GroupOrderSchema = new Schema<IGroupOrder>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    hostUserId: { type: String, required: true, index: true },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    title: { type: String, required: true },
    status: { type: String, enum: ['OPEN', 'MERGED', 'CLOSED'], default: 'OPEN' },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);

// ===== 11. GroupOrderItem =====
export interface IGroupOrderItem {
  id: string;
  groupCode: string;
  participantName: string;
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  addedAt: Date;
}

const GroupOrderItemSchema = new Schema<IGroupOrderItem>(
  {
    id: { type: String, required: true, unique: true, index: true },
    groupCode: { type: String, required: true, uppercase: true, index: true },
    participantName: { type: String, required: true },
    dishId: { type: String, required: true },
    dishName: { type: String, required: true },
    unitPrice: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    addedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
GroupOrderItemSchema.index({ groupCode: 1, addedAt: 1 });

export const UserModel: Model<IUser> = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
export const SessionModel: Model<ISession> = mongoose.models.Session || mongoose.model<ISession>('Session', SessionSchema);
export const RestaurantModel: Model<IRestaurant> = mongoose.models.Restaurant || mongoose.model<IRestaurant>('Restaurant', RestaurantSchema);
export const DishModel: Model<IDish> = mongoose.models.Dish || mongoose.model<IDish>('Dish', DishSchema);
export const CartItemModel: Model<ICartItem> = mongoose.models.CartItem || mongoose.model<ICartItem>('CartItem', CartItemSchema);
export const OrderConfirmationModel: Model<IOrderConfirmation> =
  mongoose.models.OrderConfirmation || mongoose.model<IOrderConfirmation>('OrderConfirmation', OrderConfirmationSchema);
export const OrderModel: Model<IOrder> = mongoose.models.Order || mongoose.model<IOrder>('Order', OrderSchema);
export const ConversationModel: Model<IConversation> =
  mongoose.models.Conversation || mongoose.model<IConversation>('Conversation', ConversationSchema);
export const MessageModel: Model<IMessage> = mongoose.models.Message || mongoose.model<IMessage>('Message', MessageSchema);
export const GroupOrderModel: Model<IGroupOrder> =
  mongoose.models.GroupOrder || mongoose.model<IGroupOrder>('GroupOrder', GroupOrderSchema);
export const GroupOrderItemModel: Model<IGroupOrderItem> =
  mongoose.models.GroupOrderItem || mongoose.model<IGroupOrderItem>('GroupOrderItem', GroupOrderItemSchema);
