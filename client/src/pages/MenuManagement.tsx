
import {
  useEffect,
  useState,
} from "react";

import type { FormEvent } from "react";

import "./MenuManagement.css";

const API =
  "http://localhost:5000/api/admin-menu";

interface Props {
  token: string;
  onChanged: () => void;
}

interface Category {
  id: number;
  name: string;
}

interface MenuItem {
  id: number;
  categoryId: number;
  name: string;
  description: string | null;
  price: string;
  isVeg: boolean;
  isAvailable: boolean;
  isBestseller: boolean;
  category: Category;
}

interface MenuData {
  categories: Category[];
  items: MenuItem[];
}

interface FoodForm {
  name: string;
  categoryId: string;
  description: string;
  price: string;
  isVeg: boolean;
  isAvailable: boolean;
  isBestseller: boolean;
}

const emptyForm: FoodForm = {
  name: "",
  categoryId: "",
  description: "",
  price: "",
  isVeg: true,
  isAvailable: true,
  isBestseller: false,
};

async function menuRequest<T>(
  path: string,
  token: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal
): Promise<T> {

  const response = await fetch(
    `${API}${path}`,
    {
      method,

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },

      body: body
        ? JSON.stringify(body)
        : undefined,

      signal,
      cache: "no-store",
    }
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || "Menu request failed."
    );
  }

  return result as T;
}

function currency(value: string) {
  return Number(value).toLocaleString(
    "en-IN",
    {
      style: "currency",
      currency: "INR",
    }
  );
}

export default function MenuManagement({
  token,
  onChanged,
}: Props) {

  const [categories, setCategories] =
    useState<Category[]>([]);

  const [items, setItems] =
    useState<MenuItem[]>([]);

  const [categoryName, setCategoryName] =
    useState("");

  const [editingCategory, setEditingCategory] =
    useState<number | null>(null);

  const [editingId, setEditingId] =
    useState<number | null>(null);

  const [form, setForm] =
    useState<FoodForm>(emptyForm);

  const [search, setSearch] =
    useState("");

  const [categoryFilter, setCategoryFilter] =
    useState("ALL");

  const [availabilityFilter, setAvailabilityFilter] =
    useState("ALL");

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [refresh, setRefresh] =
    useState(0);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  // ========================================
  // LOAD MENU DATA
  // ========================================

  useEffect(() => {
    const controller = new AbortController();

    let active = true;

    async function loadMenu() {
      try {
        const result =
          await menuRequest<MenuData>(
            "",
            token,
            "GET",
            undefined,
            controller.signal
          );

        if (!active) return;

        setCategories(result.categories);
        setItems(result.items);

      } catch (err) {
        if (!active) return;

        setError(
          err instanceof Error
            ? err.message
            : "Unable to load menu."
        );

      } finally {
        if (active) setLoading(false);
      }
    }

    void loadMenu();

    return () => {
      active = false;
      controller.abort();
    };

  }, [token, refresh]);

  function reloadMenu() {
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  function refreshAfterChange() {
    reloadMenu();
    onChanged();
  }

  // ========================================
  // CREATE OR UPDATE CATEGORY
  // ========================================

  async function saveCategory(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (saving || loading) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const path = editingCategory === null
        ? "/categories"
        : `/categories/${editingCategory}`;

      const method = editingCategory === null
        ? "POST"
        : "PUT";

      const result = await menuRequest<{
        message: string;
      }>(
        path,
        token,
        method,
        { name: categoryName.trim() }
      );

      setNotice(result.message);
      setCategoryName("");
      setEditingCategory(null);

      refreshAfterChange();

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save category."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // CREATE OR UPDATE FOOD ITEM
  // ========================================

  async function saveItem(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (saving || loading) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const path = editingId === null
        ? "/items"
        : `/items/${editingId}`;

      const method = editingId === null
        ? "POST"
        : "PUT";

      const result = await menuRequest<{
        message: string;
      }>(
        path,
        token,
        method,

        {
          ...form,
          categoryId: Number(form.categoryId),
        }
      );

      setNotice(result.message);
      setForm({ ...emptyForm });
      setEditingId(null);

      refreshAfterChange();

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save food item."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // EDIT EXISTING FOOD ITEM
  // ========================================

  function editItem(item: MenuItem) {
    setEditingId(item.id);

    setForm({
      name: item.name,
      categoryId: String(item.categoryId),
      description: item.description ?? "",
      price: String(item.price),
      isVeg: item.isVeg,
      isAvailable: item.isAvailable,
      isBestseller: item.isBestseller,
    });

    document.getElementById(
      "menu-food-form"
    )?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  // ========================================
  // CHANGE AVAILABILITY
  // ========================================

  async function toggleAvailability(
    item: MenuItem
  ) {
    if (saving || loading) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const result = await menuRequest<{
        message: string;
      }>(
        `/items/${item.id}/availability`,
        token,
        "PATCH",

        {
          isAvailable: !item.isAvailable,
        }
      );

      if (editingId === item.id) {
        setForm((previous) => ({
          ...previous,
          isAvailable: !item.isAvailable,
        }));
      }

      setNotice(result.message);
      refreshAfterChange();

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to change availability."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // SEARCH AND FILTER
  // ========================================

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(
        search.trim().toLowerCase()
      );

    const matchesCategory =
      categoryFilter === "ALL" ||
      String(item.categoryId) === categoryFilter;

    const matchesAvailability =
      availabilityFilter === "ALL" ||
      (
        availabilityFilter === "AVAILABLE" &&
        item.isAvailable
      ) ||
      (
        availabilityFilter === "UNAVAILABLE" &&
        !item.isAvailable
      );

    return (
      matchesSearch &&
      matchesCategory &&
      matchesAvailability
    );
  });

  const busy = loading || saving;

  // ========================================
  // MENU MANAGEMENT INTERFACE
  // ========================================

  return (
    <section className="mm-section">

      <div className="mm-heading">
        <div>
          <span className="mm-eyebrow">
            MENU CONTROL
          </span>

          <h2>Menu Management</h2>

          <p>
            Manage categories, food items,
            pricing and availability.
          </p>
        </div>

        <button
          type="button"
          className="mm-secondary"
          disabled={busy}
          onClick={() => {
            setError("");
            reloadMenu();
          }}
        >
          Refresh Menu
        </button>
      </div>

      {error && (
        <div className="mm-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="mm-success" role="status">
          {notice}
        </div>
      )}

      {loading && (
        <p role="status">Loading menu...</p>
      )}

      {/* MENU STATISTICS */}

      <div className="mm-stats">

        <div>
          <span>Categories</span>
          <strong>{categories.length}</strong>
        </div>

        <div>
          <span>Total Food Items</span>
          <strong>{items.length}</strong>
        </div>

        <div>
          <span>Available</span>
          <strong>
            {items.filter(
              (item) => item.isAvailable
            ).length}
          </strong>
        </div>

        <div>
          <span>Unavailable</span>
          <strong>
            {items.filter(
              (item) => !item.isAvailable
            ).length}
          </strong>
        </div>

      </div>

      {/* CATEGORY MANAGEMENT */}

      <div className="mm-panel">

        <h3>Manage Categories</h3>

        <form
          className="mm-category-form"
          onSubmit={saveCategory}
        >

          <input
            aria-label="Category name"
            placeholder="Enter category name"
            value={categoryName}
            minLength={2}
            maxLength={80}
            required
            onChange={(event) =>
              setCategoryName(event.target.value)
            }
          />

          <button
            type="submit"
            disabled={busy}
          >
            {editingCategory === null
              ? "Add Category"
              : "Save Category"}
          </button>

          {editingCategory !== null && (
            <button
              type="button"
              className="mm-secondary"
              disabled={busy}
              onClick={() => {
                setEditingCategory(null);
                setCategoryName("");
              }}
            >
              Cancel
            </button>
          )}

        </form>

        <div className="mm-category-list">

          {categories.map((category) => (
            <button
              type="button"
              className="mm-category"
              key={category.id}
              disabled={busy}
              onClick={() => {
                setEditingCategory(category.id);
                setCategoryName(category.name);
              }}
            >
              {category.name} · Edit
            </button>
          ))}

        </div>

      </div>

      {/* ADD OR EDIT FOOD FORM */}

      <div
        className="mm-panel"
        id="menu-food-form"
      >

        <h3>
          {editingId === null
            ? "Add New Food Item"
            : `Edit Food Item #${editingId}`}
        </h3>

        <form onSubmit={saveItem}>

          <div className="mm-form-grid">

            <label>
              Food Name

              <input
                value={form.name}
                required
                minLength={2}
                maxLength={100}
                placeholder="Example: Paneer Pizza"
                onChange={(event) =>
                  setForm({
                    ...form,
                    name: event.target.value,
                  })
                }
              />
            </label>

            <label>
              Category

              <select
                required
                value={form.categoryId}
                onChange={(event) =>
                  setForm({
                    ...form,
                    categoryId: event.target.value,
                  })
                }
              >

                <option value="">
                  Select Category
                </option>

                {categories.map((category) => (
                  <option
                    key={category.id}
                    value={category.id}
                  >
                    {category.name}
                  </option>
                ))}

              </select>
            </label>

            <label>
              Price (INR)

              <input
                type="number"
                min="0"
                max="99999999.99"
                step="0.01"
                value={form.price}
                required
                placeholder="199.00"
                onChange={(event) =>
                  setForm({
                    ...form,
                    price: event.target.value,
                  })
                }
              />
            </label>

            <label>
              Food Type

              <select
                value={form.isVeg ? "VEG" : "NONVEG"}
                onChange={(event) =>
                  setForm({
                    ...form,
                    isVeg:
                      event.target.value === "VEG",
                  })
                }
              >
                <option value="VEG">
                  Vegetarian
                </option>

                <option value="NONVEG">
                  Non-Vegetarian
                </option>
              </select>
            </label>

          </div>

          <label>
            Description

            <textarea
              rows={3}
              maxLength={500}
              placeholder="Describe this food item..."
              value={form.description}
              onChange={(event) =>
                setForm({
                  ...form,
                  description: event.target.value,
                })
              }
            />
          </label>

          <div className="mm-options">

            <label>
              <input
                type="checkbox"
                checked={form.isAvailable}
                onChange={(event) =>
                  setForm({
                    ...form,
                    isAvailable: event.target.checked,
                  })
                }
              />

              Available for ordering
            </label>

            <label>
              <input
                type="checkbox"
                checked={form.isBestseller}
                onChange={(event) =>
                  setForm({
                    ...form,
                    isBestseller: event.target.checked,
                  })
                }
              />

              Bestseller
            </label>

          </div>

          <div className="mm-buttons">

            <button
              type="submit"
              disabled={busy}
            >
              {saving
                ? "Saving..."
                : editingId === null
                  ? "Add Food Item"
                  : "Save Changes"}
            </button>

            {editingId !== null && (
              <button
                type="button"
                className="mm-secondary"
                disabled={busy}
                onClick={() => {
                  setEditingId(null);
                  setForm({ ...emptyForm });
                }}
              >
                Cancel Editing
              </button>
            )}

          </div>

        </form>

      </div>

      {/* EXISTING FOOD ITEMS */}

      <div className="mm-panel">

        <h3>Restaurant Menu Items</h3>

        <div className="mm-filters">

          <input
            aria-label="Search food items"
            placeholder="Search food items..."
            value={search}
            onChange={(event) =>
              setSearch(event.target.value)
            }
          />

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(event) =>
              setCategoryFilter(event.target.value)
            }
          >
            <option value="ALL">
              All Categories
            </option>

            {categories.map((category) => (
              <option
                key={category.id}
                value={category.id}
              >
                {category.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by availability"
            value={availabilityFilter}
            onChange={(event) =>
              setAvailabilityFilter(event.target.value)
            }
          >
            <option value="ALL">All Items</option>

            <option value="AVAILABLE">
              Available
            </option>

            <option value="UNAVAILABLE">
              Unavailable
            </option>
          </select>

        </div>

        <p>
          {filteredItems.length} food items found
        </p>

        <div className="mm-food-grid">

          {filteredItems.map((item) => (

            <article
              className="mm-food-card"
              key={item.id}
            >

              <div className="mm-card-heading">

                <span
                  className={
                    item.isVeg
                      ? "mm-veg"
                      : "mm-nonveg"
                  }
                >
                  {item.isVeg
                    ? "● VEG"
                    : "● NON-VEG"}
                </span>

                {item.isBestseller && (
                  <span className="mm-bestseller">
                    ★ Bestseller
                  </span>
                )}

              </div>

              <h3>{item.name}</h3>

              <span className="mm-muted">
                {item.category.name}
              </span>

              <p>
                {item.description ||
                  "No description added."}
              </p>

              <strong className="mm-price">
                {currency(item.price)}
              </strong>

              <span
                className={
                  item.isAvailable
                    ? "mm-available"
                    : "mm-unavailable"
                }
              >
                {item.isAvailable
                  ? "Available"
                  : "Out of Stock"}
              </span>

              <div className="mm-buttons">

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => editItem(item)}
                >
                  Edit
                </button>

                <button
                  type="button"
                  className="mm-secondary"
                  disabled={busy}
                  onClick={() =>
                    void toggleAvailability(item)
                  }
                >
                  {item.isAvailable
                    ? "Mark Unavailable"
                    : "Make Available"}
                </button>

              </div>

            </article>

          ))}

        </div>

        {!loading && filteredItems.length === 0 && (
          <p>No matching food items found.</p>
        )}

      </div>

    </section>
  );
}
