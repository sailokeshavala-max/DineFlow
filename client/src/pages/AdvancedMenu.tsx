
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./RestaurantSettings.css";

const API =
  "http://localhost:5000/api/admin-menu-options";

interface Option {
  name: string;
  price: string;
}

interface FoodItem {
  id: number;
  name: string;
  price: string;
  imageUrl: string | null;
  category: { name: string };

  variants: {
    id: number;
    name: string;
    extraPrice: string;
  }[];

  addOns: {
    id: number;
    name: string;
    price: string;
  }[];
}

interface Draft {
  imageUrl: string;
  variants: Option[];
  addOns: Option[];
}

function createDraft(item: FoodItem): Draft {
  return {
    imageUrl: item.imageUrl ?? "",

    variants: item.variants.map(v => ({
      name: v.name,
      price: v.extraPrice,
    })),

    addOns: item.addOns.map(a => ({
      name: a.name,
      price: a.price,
    })),
  };
}

interface Props {
  token: string;
}

export default function AdvancedMenu({
  token,
}: Props) {

  const [items, setItems] =
    useState<FoodItem[]>([]);

  const [selected, setSelected] =
    useState<number | null>(null);

  const [draft, setDraft] =
    useState<Draft>({
      imageUrl: "",
      variants: [],
      addOns: [],
    });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {

    const controller = new AbortController();

    async function load() {

      try {

        const response = await fetch(API, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || "Unable to load menu."
          );
        }

        if (controller.signal.aborted) return;

        setItems(data.items);
        setError("");

        const first = data.items[0] as
          FoodItem | undefined;

        setSelected(first?.id ?? null);

        setDraft(first
          ? createDraft(first)
          : {
              imageUrl: "",
              variants: [],
              addOns: [],
            }
        );

      } catch (err) {

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load menu."
          );
        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => controller.abort();

  }, [token, refresh]);

  const current = items.find(
    item => item.id === selected
  );

  const dirty = current
    ? JSON.stringify(draft) !==
      JSON.stringify(createDraft(current))
    : false;

  const busy = loading || saving;

  function selectItem(id: number) {

    if (
      dirty &&
      !window.confirm("Discard unsaved changes?")
    ) return;

    const item = items.find(i => i.id === id);

    if (!item) return;

    setSelected(id);
    setDraft(createDraft(item));
    setError("");
    setNotice("");
  }

  function updateOption(
    type: "variants" | "addOns",
    index: number,
    field: "name" | "price",
    value: string
  ) {

    setDraft(previous => ({
      ...previous,
      [type]: previous[type].map((option, i) =>
        i === index
          ? { ...option, [field]: value }
          : option
      ),
    }));
  }

  function addOption(type: "variants" | "addOns") {

    setDraft(previous => ({
      ...previous,
      [type]: [
        ...previous[type],
        { name: "", price: "0" },
      ],
    }));
  }

  function removeOption(
    type: "variants" | "addOns",
    index: number
  ) {

    setDraft(previous => ({
      ...previous,
      [type]: previous[type].filter(
        (_, i) => i !== index
      ),
    }));
  }

  async function save(event: FormEvent) {

    event.preventDefault();

    if (selected === null || busy) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const response = await fetch(
        `${API}/${selected}`,
        {
          method: "PUT",

          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },

          body: JSON.stringify(draft),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Unable to save options."
        );
      }

      setItems(previous =>
        previous.map(item =>
          item.id === selected
            ? data.item
            : item
        )
      );

      setDraft(createDraft(data.item));
      setNotice("Menu options saved successfully.");

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to save options."
      );

    } finally {
      setSaving(false);
    }
  }

  return (

    <section className="rs-section">

      <div className="rs-heading">

        <div>
          <span className="rs-eyebrow">
            MENU CONFIGURATION
          </span>

          <h2>Food Images & Options</h2>

          <p>
            Manage food photos, portions and extras.
          </p>
        </div>

        <button
          type="button"
          className="rs-secondary"
          disabled={busy}
          onClick={() => {
            if (
              dirty &&
              !window.confirm("Discard unsaved changes?")
            ) return;

            setLoading(true);
            setNotice("");
            setRefresh(v => v + 1);
          }}
        >
          Refresh Menu
        </button>

      </div>

      {error && (
        <div className="rs-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="rs-success" role="status">
          {notice}
        </div>
      )}

      {loading && <p>Loading menu...</p>}

      <div className="rs-panel">

        <label>
          Select Food Item

          <select
            value={selected ?? ""}
            disabled={busy}
            style={{
              padding: "14px",
              borderRadius: "8px",
              background: "#142018",
              color: "#eef5ee",
              border: "1px solid #405246",
            }}
            onChange={e =>
              selectItem(Number(e.target.value))
            }
          >
            <option value="">Select an item</option>

            {items.map(item => (
              <option key={item.id} value={item.id}>
                {item.name} — {item.category.name}
              </option>
            ))}
          </select>

        </label>

      </div>

      {current && (

        <form onSubmit={save}>

          <div className="rs-panel">

            <h3>Food Image</h3>

            <label>
              HTTPS Image URL

              <input
                type="url"
                value={draft.imageUrl}
                disabled={busy}
                placeholder="https://example.com/food.jpg"
                onChange={e =>
                  setDraft(previous => ({
                    ...previous,
                    imageUrl: e.target.value,
                  }))
                }
              />
            </label>

            {draft.imageUrl.startsWith("https://") && (

              <img
                src={draft.imageUrl}
                alt={current.name}
                referrerPolicy="no-referrer"
                style={{
                  width: "100%",
                  maxWidth: "320px",
                  height: "190px",
                  objectFit: "cover",
                  borderRadius: "12px",
                  marginTop: "20px",
                }}
              />

            )}

            <p className="rs-muted">
              Base price: ₹{current.price}
            </p>

          </div>

          {(["variants", "addOns"] as const).map(type => (

            <div className="rs-panel" key={type}>

              <div className="rs-heading">

                <h3>
                  {type === "variants"
                    ? "Portion Sizes"
                    : "Add-ons & Extras"}
                </h3>

                <button
                  type="button"
                  disabled={
                    busy || draft[type].length >= 30
                  }
                  onClick={() => addOption(type)}
                >
                  + Add Option
                </button>

              </div>

              {draft[type].length === 0 && (
                <p>No options configured.</p>
              )}

              {draft[type].map((option, index) => (

                <div
                  className="rs-form-grid"
                  key={index}
                  style={{
                    borderBottom: "1px solid #405246",
                    paddingBottom: "20px",
                  }}
                >

                  <label>
                    Option Name

                    <input
                      required
                      maxLength={80}
                      disabled={busy}
                      value={option.name}
                      placeholder={
                        type === "variants"
                          ? "Large"
                          : "Extra Cheese"
                      }
                      onChange={e =>
                        updateOption(
                          type, index,
                          "name", e.target.value
                        )
                      }
                    />
                  </label>

                  <label>
                    Extra Price (₹)

                    <input
                      type="number"
                      min="0"
                      max="99999999.99"
                      step="0.01"
                      required
                      disabled={busy}
                      value={option.price}
                      onChange={e =>
                        updateOption(
                          type, index,
                          "price", e.target.value
                        )
                      }
                    />
                  </label>

                  <button
                    type="button"
                    disabled={busy}
                    style={{
                      background: "#783535",
                      color: "#ffffff",
                    }}
                    onClick={() =>
                      removeOption(type, index)
                    }
                  >
                    Remove Option
                  </button>

                </div>

              ))}

            </div>

          ))}

          <div className="rs-panel rs-buttons">

            <button
              type="submit"
              disabled={busy || !dirty}
            >
              {saving ? "Saving..." : "Save All Changes"}
            </button>

            <button
              type="button"
              className="rs-secondary"
              disabled={busy || !dirty}
              onClick={() => {
                setDraft(createDraft(current));
                setNotice("");
                setError("");
              }}
            >
              Reset Changes
            </button>

          </div>

        </form>

      )}

    </section>

  );
}
