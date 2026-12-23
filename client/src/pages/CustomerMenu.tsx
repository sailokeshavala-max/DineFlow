import { useEffect, useRef, useState } from "react";
import CustomerCheckout from "./CustomerCheckout";
import "./CustomerMenu.css";
import "./CustomerOptions.css";
import useRestaurantSettings from "../hooks/useRestaurantSettings";
import { calculateTaxPaise } from "../utils/tax";

const API = "http://localhost:5000/api";

// ==========================================
// TYPES AND INTERFACES
// ==========================================

interface Variant {
  id: number;
  name: string;
  extraPrice: string;
}

interface AddOn {
  id: number;
  name: string;
  price: string;
}

interface FoodItem {
  id: number;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  isVeg: boolean;
  isBestseller: boolean;
  variants: Variant[];
  addOns: AddOn[];
}

interface Category {
  id: number;
  name: string;
  menuItems: FoodItem[];
}

interface RestaurantTable {
  number: number;
  capacity: number;
}

interface CartItem {
  key: string;
  item: FoodItem;
  variant: Variant | null;
  addOns: AddOn[];
  quantity: number;
  unitPricePaise: number;
}

// ==========================================
// FOOD CATEGORY ICONS
// ==========================================

const foodIcons: Record<string, string> = {
  Starters: "🍢",
  "South Indian": "🥘",
  "North Indian": "🍲",
  Biryani: "🍛",
  Chinese: "🍜",
  "Fast Food": "🍔",
  Beverages: "🥤",
  Desserts: "🍨",
};

function toPaise(value: string | number) {
  return Math.round(Number(value) * 100);
}

function formatPrice(price: number) {
  return price.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });
}

// ==========================================
// CUSTOMER MENU COMPONENT
// ==========================================

function CustomerMenu() {

  const {
    gstBasisPoints,
    loading: settingsLoading,
    error: settingsError,
    reloadSettings,
  } = useRestaurantSettings();

  const [categories, setCategories] =
    useState<Category[]>([]);

  const [table, setTable] =
    useState<RestaurantTable | null>(null);

  const [search, setSearch] = useState("");

  const [selectedCategory, setSelectedCategory] =
    useState("All");

  const [foodType, setFoodType] =
    useState("ALL");

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [tableError, setTableError] =
    useState("");

  const [cart, setCart] =
    useState<CartItem[]>([]);

  // Customization states

  const [selectedItem, setSelectedItem] =
    useState<FoodItem | null>(null);

  const [variantId, setVariantId] =
    useState<number | null>(null);

  const [selectedAddOns, setSelectedAddOns] =
    useState<number[]>([]);

  const [quantity, setQuantity] =
    useState(1);

  const dialogRef =
    useRef<HTMLDialogElement>(null);

  const tableToken = new URLSearchParams(
    window.location.search
  ).get("table");

  // ==========================================
  // LOAD RESTAURANT MENU
  // ==========================================

  useEffect(() => {

    const controller = new AbortController();

    async function loadMenu() {

      try {

        const response = await fetch(
          `${API}/menu`,
          {
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error("Unable to load menu.");
        }

        setCategories(data.categories);

      } catch {

        if (!controller.signal.aborted) {
          setError(
            "Unable to connect to DineFlow."
          );
        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false);
        }

      }
    }

    void loadMenu();

    return () => controller.abort();

  }, []);

  // ==========================================
  // IDENTIFY RESTAURANT TABLE
  // ==========================================

  useEffect(() => {

    if (!tableToken) return;

    const token = tableToken;

    const controller = new AbortController();

    async function identifyTable() {

      try {

        const response = await fetch(
          `${API}/tables/lookup/${encodeURIComponent(token)}`,
          {
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.message ||
              "Invalid restaurant table."
          );
        }

        setTable(data.table);

      } catch (err) {

        if (!controller.signal.aborted) {

          setTableError(
            err instanceof Error
              ? err.message
              : "Unable to identify table."
          );

        }
      }
    }

    void identifyTable();

    return () => controller.abort();

  }, [tableToken]);

  // ==========================================
  // CUSTOMIZATION WINDOW
  // ==========================================

  useEffect(() => {

    const dialog = dialogRef.current;

    if (!dialog) return;

    if (selectedItem && !dialog.open) {
      dialog.showModal();
    }

    if (!selectedItem && dialog.open) {
      dialog.close();
    }

  }, [selectedItem]);

  function openCustomization(item: FoodItem) {

    setSelectedItem(item);

    const defaultVariant =
      item.variants.find(
        (variant) =>
          Number(variant.extraPrice) === 0
      ) ?? item.variants[0];

    setVariantId(defaultVariant?.id ?? null);

    setSelectedAddOns([]);

    setQuantity(1);
  }

  function closeCustomization() {
    setSelectedItem(null);
  }

  function toggleAddOn(id: number) {

    setSelectedAddOns((previous) =>
      previous.includes(id)
        ? previous.filter(
            (value) => value !== id
          )
        : [...previous, id]
    );
  }

  const chosenVariant =
    selectedItem?.variants.find(
      (variant) => variant.id === variantId
    ) ?? null;

  const chosenAddOns =
    selectedItem?.addOns.filter(
      (addOn) =>
        selectedAddOns.includes(addOn.id)
    ) ?? [];

  const customizedPricePaise =
    toPaise(selectedItem?.price ?? 0) +

    toPaise(chosenVariant?.extraPrice ?? 0) +

    chosenAddOns.reduce(
      (total, addOn) =>
        total + toPaise(addOn.price),
      0
    );

  // ==========================================
  // SHOPPING CART FUNCTIONS
  // ==========================================

  function addToCart(
    item: FoodItem,
    variant: Variant | null = null,
    extras: AddOn[] = [],
    amount = 1
  ) {

    const sortedIds = extras
      .map((extra) => extra.id)
      .sort((a, b) => a - b);

    const key =
      `${item.id}-${variant?.id ?? "base"}-${sortedIds.join(",")}`;

    const unitPricePaise =
      toPaise(item.price) +

      toPaise(variant?.extraPrice ?? 0) +

      extras.reduce(
        (total, extra) =>
          total + toPaise(extra.price),
        0
      );

    setCart((previous) => {

      const existing = previous.find(
        (entry) => entry.key === key
      );

      if (existing) {

        return previous.map((entry) =>
          entry.key === key
            ? {
                ...entry,

                quantity: Math.min(
                  99,
                  entry.quantity + amount
                ),
              }
            : entry
        );
      }

      return [
        ...previous,

        {
          key,
          item,
          variant,
          addOns: extras,
          quantity: Math.min(99, amount),
          unitPricePaise,
        },
      ];

    });
  }

  function handleAddFood(item: FoodItem) {

    if (
      item.variants.length > 0 ||
      item.addOns.length > 0
    ) {
      openCustomization(item);

    } else {
      addToCart(item);
    }
  }

  function confirmCustomization() {

    if (!selectedItem) return;

    if (
      selectedItem.variants.length > 0 &&
      !chosenVariant
    ) {
      return;
    }

    addToCart(
      selectedItem,
      chosenVariant,
      chosenAddOns,
      quantity
    );

    closeCustomization();
  }

  function changeQuantity(
    key: string,
    change: number
  ) {

    setCart((previous) =>
      previous

        .map((entry) =>
          entry.key === key
            ? {
                ...entry,

                quantity: Math.min(
                  99,
                  entry.quantity + change
                ),
              }
            : entry
        )

        .filter(
          (entry) => entry.quantity > 0
        )
    );
  }

  function removeCartItem(key: string) {

    setCart((previous) =>
      previous.filter(
        (entry) => entry.key !== key
      )
    );
  }

  function clearCart() {
    setCart([]);
  }

  // ==========================================
  // CART PRICE CALCULATIONS
  // ==========================================

  const cartCount = cart.reduce(
    (total, entry) =>
      total + entry.quantity,
    0
  );

  const subtotalPaise = cart.reduce(
    (total, entry) =>
      total +
      entry.unitPricePaise * entry.quantity,
    0
  );

  const taxPaise =
    gstBasisPoints === null
      ? null
      : calculateTaxPaise(subtotalPaise, gstBasisPoints);

  const totalPaise =
    taxPaise === null ? null : subtotalPaise + taxPaise;

  // ==========================================
  // SEARCH AND FILTERING
  // ==========================================

  const filteredCategories = categories

    .filter(
      (category) =>
        selectedCategory === "All" ||
        category.name === selectedCategory
    )

    .map((category) => ({

      ...category,

      menuItems: category.menuItems.filter(
        (item) => {

          const matchesSearch = item.name
            .toLowerCase()
            .includes(
              search.trim().toLowerCase()
            );

          const matchesFoodType =
            foodType === "ALL" ||
            (
              foodType === "VEG" &&
              item.isVeg
            ) ||
            (
              foodType === "NON_VEG" &&
              !item.isVeg
            );

          return (
            matchesSearch &&
            matchesFoodType
          );
        }
      ),

    }))

    .filter(
      (category) =>
        category.menuItems.length > 0
    );

  const totalItems = filteredCategories.reduce(
    (total, category) =>
      total + category.menuItems.length,
    0
  );

  // ==========================================
  // QUANTITY CONTROL COMPONENT
  // ==========================================

  function renderQuantity(entry: CartItem) {

    return (

      <div className="quantity-control">

        <button
          type="button"
          aria-label={`Remove one ${entry.item.name}`}
          onClick={() =>
            changeQuantity(entry.key, -1)
          }
        >
          −
        </button>

        <span>{entry.quantity}</span>

        <button
          type="button"
          aria-label={`Add one ${entry.item.name}`}
          disabled={entry.quantity >= 99}
          onClick={() =>
            changeQuantity(entry.key, 1)
          }
        >
          +
        </button>

      </div>

    );
  }

  // ==========================================
  // CUSTOMER WEBSITE INTERFACE
  // ==========================================

  return (

    <div className="customer-page">

      {/* ====================================
          HEADER
      ==================================== */}

      <header className="customer-header">

        <a
          href={`/menu${window.location.search}`}
          className="customer-logo"
        >
          🍴 DineFlow
        </a>

        <div className="customer-table">

          {table

            ? `Table ${String(
                table.number
              ).padStart(2, "0")}`

            : tableError

              ? "Invalid table"

              : tableToken

                ? "Checking table"

                : "Browse Menu"}

        </div>

        <a
          href="#customer-cart"
          className="header-cart"
        >
          🛒 Cart ({cartCount})
        </a>

      </header>

      <main className="customer-main">

        {/* ==================================
            HERO SECTION
        ================================== */}

        <section className="customer-hero">

          <div className="hero-glow"></div>

          <p className="customer-eyebrow">
            WELCOME TO DINEFLOW
          </p>

          <h1>
            Good food.
            <br />
            <span>Great moments.</span>
          </h1>

          <p>
            Explore our delicious menu and
            discover your next favourite dish.
          </p>

          {table && (

            <div className="table-information">

              Table {table.number}
              {" · "}
              {table.capacity} seats

            </div>

          )}

        </section>

        {/* TABLE IDENTIFICATION ERROR */}

        {tableError && (

          <div
            className="customer-error"
            role="alert"
          >
            {tableError}
          </div>

        )}

        {/* ==================================
            SEARCH AND CATEGORY FILTERS
        ================================== */}

        <section className="customer-controls">

         <input
  type="search"
  name="dineflow-food-search"
  className="food-search"
  aria-label="Search food"
  placeholder="Search your favourite food..."
  autoComplete="off"
  autoCorrect="off"
  autoCapitalize="off"
  spellCheck={false}
  value={search}
  onChange={(event) =>
    setSearch(event.target.value)
  }
/>

          <div className="category-buttons">

            {[
              "All",

              ...categories.map(
                (category) => category.name
              ),

            ].map((category) => (

              <button
                type="button"
                key={category}

                aria-pressed={
                  selectedCategory === category
                }

                className={
                  selectedCategory === category
                    ? "filter-active"
                    : ""
                }

                onClick={() =>
                  setSelectedCategory(category)
                }
              >
                {category}
              </button>

            ))}

          </div>

          <div className="food-type-buttons">

            {[
              {
                value: "ALL",
                label: "All food",
              },

              {
                value: "VEG",
                label: "🟢 Vegetarian",
              },

              {
                value: "NON_VEG",
                label: "🔴 Non-Vegetarian",
              },

            ].map((type) => (

              <button
                type="button"
                key={type.value}

                aria-pressed={
                  foodType === type.value
                }

                className={
                  foodType === type.value
                    ? "filter-active"
                    : ""
                }

                onClick={() =>
                  setFoodType(type.value)
                }
              >
                {type.label}
              </button>

            ))}

          </div>

        </section>

        {/* ==================================
            LOADING STATE
        ================================== */}

        {loading && (

          <div className="menu-loading">

            <div className="menu-spinner"></div>

            <p>
              Loading our delicious menu...
            </p>

          </div>

        )}

        {/* ERROR STATE */}

        {error && (

          <div
            className="customer-error"
            role="alert"
          >

            {error}

            <button
              onClick={() =>
                window.location.reload()
              }
            >
              Retry
            </button>

          </div>

        )}

        {!loading && !error && (

          <p className="food-count">
            Showing {totalItems} food items
          </p>

        )}

        {/* EMPTY SEARCH RESULT */}

        {!loading &&
          !error &&
          totalItems === 0 && (

            <div className="empty-menu">

              <h2>No food items found</h2>

              <p>
                Try another search or category.
              </p>

              <button
                onClick={() => {

                  setSearch("");

                  setFoodType("ALL");

                  setSelectedCategory("All");

                }}
              >
                Clear filters
              </button>

            </div>

        )}

        {/* ==================================
            FOOD MENU CARDS
        ================================== */}

        {filteredCategories.map((category) => (

          <section
            className="food-category-section"
            key={category.id}
          >

            <h2>{category.name}</h2>

            <div className="food-grid">

              {category.menuItems.map((item) => {

                const customizable =
                  item.variants.length > 0 ||
                  item.addOns.length > 0;

                const plainEntry = cart.find(
                  (entry) =>
                    entry.item.id === item.id &&
                    !entry.variant &&
                    entry.addOns.length === 0
                );

                return (

                  <article
                    className="food-card"
                    key={item.id}
                  >

                    <div className="food-image">

                      {item.imageUrl ? (

                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          loading="lazy"
                        />

                      ) : (

                        <span>

                          {foodIcons[
                            category.name
                          ] || "🍽️"}

                        </span>

                      )}

                      {item.isBestseller && (

                        <div className="bestseller">
                          ★ Bestseller
                        </div>

                      )}

                    </div>

                    <div className="food-details">

                      <span
                        className={
                          item.isVeg
                            ? "veg-label"
                            : "nonveg-label"
                        }
                      >

                        {item.isVeg
                          ? "● Vegetarian"
                          : "● Non-Vegetarian"}

                      </span>

                      <h3>{item.name}</h3>

                      <p>

                        {item.description ||
                          "Freshly prepared for you."}

                      </p>

                      {customizable && (

                        <span className="customizable-label">
                          ✦ Customizable
                        </span>

                      )}

                      <div className="food-bottom">

                        <strong>

                          {formatPrice(
                            Number(item.price)
                          )}

                        </strong>

                        {!customizable &&
                        plainEntry ? (

                          renderQuantity(plainEntry)

                        ) : (

                          <button
                            type="button"
                            className="add-cart-button"
                            onClick={() =>
                              handleAddFood(item)
                            }
                          >

                            {customizable
                              ? "+ Customize"
                              : "+ Add"}

                          </button>

                        )}

                      </div>

                    </div>

                  </article>

                );
              })}

            </div>

          </section>

        ))}

        {/* ==================================
            SHOPPING CART
        ================================== */}

        <section
          id="customer-cart"
          className="customer-cart-section"
        >

          <div className="cart-heading">

            <div>

              <p className="customer-eyebrow">
                YOUR SELECTION
              </p>

              <h2>
                🛒 Your Shopping Cart
              </h2>

              <p>
                {cartCount} items selected
              </p>

            </div>

            {cartCount > 0 && (

              <button
                className="clear-cart-button"
                onClick={clearCart}
              >
                Clear Cart
              </button>

            )}

          </div>

          {/* EMPTY CART */}

          {cart.length === 0 ? (

            <div className="empty-cart">

              <span>🛍️</span>

              <h3>Your cart is empty</h3>

              <p>
                Add your favourite dishes.
              </p>

            </div>

          ) : (

            <>

              <div className="cart-items">

                {cart.map((entry) => (

                  <div
                    className="cart-item"
                    key={entry.key}
                  >

                    <div className="cart-item-info">

                      <h3>{entry.item.name}</h3>

                      {entry.variant && (

                        <div className="cart-customization">

                          Portion:{" "}
                          {entry.variant.name}

                        </div>

                      )}

                      {entry.addOns.length > 0 && (

                        <div className="cart-customization">

                          Extras:{" "}

                          {entry.addOns
                            .map(
                              (extra) => extra.name
                            )
                            .join(", ")}

                        </div>

                      )}

                      <p>

                        {formatPrice(
                          entry.unitPricePaise / 100
                        )}

                        {" × "}

                        {entry.quantity}

                      </p>

                    </div>

                    {renderQuantity(entry)}

                    <strong className="cart-item-total">

                      {formatPrice(
                        (
                          entry.unitPricePaise *
                          entry.quantity
                        ) / 100
                      )}

                    </strong>

                    <button
                      className="remove-cart-button"

                      aria-label={
                        `Remove ${entry.item.name}`
                      }

                      onClick={() =>
                        removeCartItem(entry.key)
                      }
                    >
                      ✕
                    </button>

                  </div>

                ))}

              </div>

              {/* ==================================
                  CART PRICE SUMMARY
              ================================== */}

              <div className="cart-summary">

                <div className="cart-summary-row">

                  <span>Total Items</span>

                  <strong>{cartCount}</strong>

                </div>

                <div className="cart-summary-row">

                  <span>Subtotal</span>

                  <strong>

                    {formatPrice(
                      subtotalPaise / 100
                    )}

                  </strong>

                </div>

                <div className="cart-summary-row">
                  <span>
                    GST{gstBasisPoints !== null
                      ? ` (${gstBasisPoints / 100}%)`
                      : ""}
                  </span>
                  <strong>
                    {taxPaise === null
                      ? (settingsLoading ? "Loading..." : "Unavailable")
                      : formatPrice(taxPaise / 100)}
                  </strong>
                </div>

                <hr />

                <div className="cart-summary-row cart-total">
                  <span>Grand Total</span>
                  <strong>
                    {totalPaise === null
                      ? (settingsLoading ? "Loading..." : "Unavailable")
                      : formatPrice(totalPaise / 100)}
                  </strong>
                </div>

              </div>

            </>

          )}

        </section>

        {/* ==================================
            NEW SECURE CHECKOUT COMPONENT
            CONNECTED TO BACKEND ORDER API
        ================================== */}

        {cart.length > 0 && settingsError && (
          <div className="customer-error" role="alert">
            <p>{settingsError}</p>
            <button
              type="button"
              className="checkout-button"
              onClick={reloadSettings}
            >
              Retry Restaurant Settings
            </button>
          </div>
        )}

        <CustomerCheckout

          tableToken={tableToken}

          tableNumber={table?.number ?? null}

          subtotalPaise={subtotalPaise}
          gstBasisPoints={gstBasisPoints}
          taxPaise={taxPaise}
          totalPaise={totalPaise}

          items={cart.map((entry) => ({

            menuItemId: entry.item.id,

            quantity: entry.quantity,

            variantId:
              entry.variant?.id ?? null,

            addOnIds: entry.addOns.map(
              (extra) => extra.id
            ),

          }))}

          onPlaced={() => setCart([])}

        />

      </main>

      {/* ====================================
          FOOD CUSTOMIZATION WINDOW
      ==================================== */}

      <dialog
        ref={dialogRef}

        className="customization-dialog"

        aria-labelledby="customization-title"

        onCancel={(event) => {
          event.preventDefault();
          closeCustomization();
        }}

        onClose={closeCustomization}
      >

        {selectedItem && (

          <div className="customization-panel">

            <div className="customization-heading">

              <div>

                <p className="customer-eyebrow">
                  MAKE IT YOUR WAY
                </p>

                <h2 id="customization-title">

                  {selectedItem.name}

                </h2>

              </div>

              <button
                className="close-customization"
                aria-label="Close customization"
                onClick={closeCustomization}
              >
                ✕
              </button>

            </div>

            <p className="customization-description">

              {selectedItem.description}

            </p>

            <strong className="customization-base-price">

              Base price:{" "}

              {formatPrice(
                Number(selectedItem.price)
              )}

            </strong>

            {/* PORTION SELECTION */}

            {selectedItem.variants.length > 0 && (

              <fieldset className="option-group">

                <legend>
                  Choose portion size
                </legend>

                {selectedItem.variants.map(
                  (variant) => (

                    <label

                      className={`option-row ${
                        variantId === variant.id
                          ? "option-selected"
                          : ""
                      }`}

                      key={variant.id}
                    >

                      <input
                        type="radio"
                        name="portion"

                        checked={
                          variantId === variant.id
                        }

                        onChange={() =>
                          setVariantId(variant.id)
                        }
                      />

                      <span>{variant.name}</span>

                      <strong>

                        {formatPrice(
                          (
                            toPaise(
                              selectedItem.price
                            ) +

                            toPaise(
                              variant.extraPrice
                            )
                          ) / 100
                        )}

                      </strong>

                    </label>

                  )
                )}

              </fieldset>

            )}

            {/* FOOD ADD-ONS */}

            {selectedItem.addOns.length > 0 && (

              <fieldset className="option-group">

                <legend>Extra add-ons</legend>

                {selectedItem.addOns.map(
                  (addOn) => (

                    <label

                      className={`option-row ${
                        selectedAddOns.includes(
                          addOn.id
                        )
                          ? "option-selected"
                          : ""
                      }`}

                      key={addOn.id}
                    >

                      <input
                        type="checkbox"

                        checked={
                          selectedAddOns.includes(
                            addOn.id
                          )
                        }

                        onChange={() =>
                          toggleAddOn(addOn.id)
                        }
                      />

                      <span>{addOn.name}</span>

                      <strong>

                        +{formatPrice(
                          Number(addOn.price)
                        )}

                      </strong>

                    </label>

                  )
                )}

              </fieldset>

            )}

            {/* CUSTOMIZATION QUANTITY */}

            <div className="customization-quantity">

              <strong>Quantity</strong>

              <div className="quantity-control">

                <button

                  disabled={quantity <= 1}

                  aria-label="Decrease quantity"

                  onClick={() =>
                    setQuantity((q) => q - 1)
                  }
                >
                  −
                </button>

                <span>{quantity}</span>

                <button

                  disabled={quantity >= 99}

                  aria-label="Increase quantity"

                  onClick={() =>
                    setQuantity((q) => q + 1)
                  }
                >
                  +
                </button>

              </div>

            </div>

            {/* CUSTOMIZATION PRICE */}

            <div className="customization-total">

              <span>Total price</span>

              <strong>

                {formatPrice(
                  (
                    customizedPricePaise *
                    quantity
                  ) / 100
                )}

              </strong>

            </div>

            {/* CONFIRM CUSTOMIZATION */}

            <button
              className="confirm-customization"
              onClick={confirmCustomization}
            >

              Add to Cart ·{" "}

              {formatPrice(
                (
                  customizedPricePaise *
                  quantity
                ) / 100
              )}

            </button>

          </div>

        )}

      </dialog>

      {/* ====================================
          FOOTER
      ==================================== */}

      <footer className="customer-footer">

        <h3>🍴 DineFlow Restaurant</h3>

        <p>
          Good food brings people together.
        </p>

        <a href="/">
          Staff Login
        </a>

      </footer>

    </div>

  );
}

export default CustomerMenu;
