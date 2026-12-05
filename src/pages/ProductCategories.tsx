import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Layers,
  Package,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Pencil,
  ChevronRight,
  FolderPlus,
} from 'lucide-react';
import { storeDb as supabase } from '../lib/storeDb';
import { ProductCategory, ProductSubcategory } from '../types';
import {
  CATEGORY_ICON_OPTIONS,
  guessCategoryIconKey,
  renderCategoryIcon,
} from '../utils/categoryIcons';

interface CategoryProductRow {
  id: string;
  name: string;
  image_url?: string | null;
  selling_price: number;
  stock_qty: number;
  unit: string;
  category?: string | null;
  sub_category?: string | null;
}

export interface ProductCategoriesProps {
  currentUser: any;
  onNavigateToProducts?: () => void;
  onNavigateToPos?: () => void;
}

type DragPayload =
  | { type: 'products'; ids: string[] }
  | { type: 'subcategory'; subcategoryId: string; sourceCategoryId: string }
  | null;

type DropHighlight =
  | { type: 'category'; id: string }
  | { type: 'subcategory'; id: string }
  | null;

const isUncategorizedCategory = (cat?: string | null): boolean => {
  const c = (cat || '').trim().toLowerCase();
  return !c || c === 'general' || c === 'general retail' || c === 'uncategorized';
};

export const ProductCategories: React.FC<ProductCategoriesProps> = ({
  currentUser,
  onNavigateToProducts,
}) => {
  const storeId = currentUser?.id as string | undefined;

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ProductSubcategory[]>([]);
  const [products, setProducts] = useState<CategoryProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingNote, setSyncingNote] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Left Pane Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [productFilter, setProductFilter] = useState<'all' | 'uncategorized' | 'no_sub'>('all');
  const [activeFilterCategory, setActiveFilterCategory] = useState<ProductCategory | null>(null);
  const [activeFilterSubcategory, setActiveFilterSubcategory] = useState<ProductSubcategory | null>(
    null
  );

  // Dual-Mode Pick & Drop State
  const [pickedProductIds, setPickedProductIds] = useState<string[]>([]);
  const [pickedSubcategoryId, setPickedSubcategoryId] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload>(null);
  const [dragOverTarget, setDragOverTarget] = useState<DropHighlight>(null);
  const [isApplyingDrop, setIsApplyingDrop] = useState(false);

  // Create / Edit Category Modal State
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategory | null>(null);
  const [categoryNameInput, setCategoryNameInput] = useState('');
  const [categoryIconInput, setCategoryIconInput] = useState('Package');
  const [savingCategory, setSavingCategory] = useState(false);

  // Inline Subcategory Add inside a Category Card
  const [addingSubForCatId, setAddingSubForCatId] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [savingNewSub, setSavingNewSub] = useState(false);

  // Inline Subcategory Rename
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingSubName, setEditingSubName] = useState('');
  const [savingEditSub, setSavingEditSub] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  }, []);

  // Load categories, subcategories & store products + run auto-sync safety
  const loadDataAndAutoSync = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const [catRes, subRes, prodRes] = await Promise.all([
        supabase
          .from('product_categories')
          .select('id, store_id, name, icon_key, sort_order, created_at')
          .eq('store_id', storeId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('product_subcategories')
          .select('id, store_id, category_id, name, sort_order, created_at')
          .eq('store_id', storeId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('products')
          .select('id, name, image_url, selling_price, stock_qty, unit, category, sub_category')
          .eq('store_id', storeId)
          .order('name', { ascending: true }),
      ]);

      if (catRes.error) throw catRes.error;
      if (subRes.error) throw subRes.error;
      if (prodRes.error) throw prodRes.error;

      let loadedCats: ProductCategory[] = catRes.data || [];
      let loadedSubs: ProductSubcategory[] = subRes.data || [];
      const loadedProds: CategoryProductRow[] = prodRes.data || [];

      // Auto-sync safety: create any missing categories/subcategories referenced on existing products
      const catByLowerName = new Map<string, ProductCategory>();
      for (const c of loadedCats) {
        catByLowerName.set(c.name.trim().toLowerCase(), c);
      }

      const missingCatNames: string[] = [];
      const seenNewCatLower = new Set<string>();
      for (const p of loadedProds) {
        const rawCat = (p.category || '').trim();
        if (!rawCat) continue;
        const lower = rawCat.toLowerCase();
        if (!catByLowerName.has(lower) && !seenNewCatLower.has(lower)) {
          seenNewCatLower.add(lower);
          missingCatNames.push(rawCat);
        }
      }

      if (missingCatNames.length > 0) {
        let nextOrder =
          loadedCats.reduce((max, c) => Math.max(max, Number(c.sort_order) || 0), 0) + 1;
        const insertCatRows = missingCatNames.map((catName) => ({
          store_id: storeId,
          name: catName,
          icon_key: guessCategoryIconKey(catName),
          sort_order: nextOrder++,
        }));

        const { data: insertedCats, error: insCatErr } = await supabase
          .from('product_categories')
          .insert(insertCatRows)
          .select('id, store_id, name, icon_key, sort_order, created_at');

        if (!insCatErr && insertedCats) {
          loadedCats = [...loadedCats, ...insertedCats];
          for (const c of insertedCats) {
            catByLowerName.set(c.name.trim().toLowerCase(), c);
          }
        }
      }

      // Sync missing subcategories from existing products
      const subKeySet = new Set<string>();
      for (const s of loadedSubs) {
        subKeySet.add(`${s.category_id}::${s.name.trim().toLowerCase()}`);
      }

      const missingSubRows: Array<{
        store_id: string;
        category_id: string;
        name: string;
        sort_order: number;
      }> = [];
      let nextSubOrder =
        loadedSubs.reduce((max, s) => Math.max(max, Number(s.sort_order) || 0), 0) + 1;

      for (const p of loadedProds) {
        const rawCat = (p.category || '').trim();
        const rawSub = (p.sub_category || '').trim();
        if (!rawCat || !rawSub) continue;
        const parentCat = catByLowerName.get(rawCat.toLowerCase());
        if (!parentCat) continue;
        const subKey = `${parentCat.id}::${rawSub.toLowerCase()}`;
        if (!subKeySet.has(subKey)) {
          subKeySet.add(subKey);
          missingSubRows.push({
            store_id: storeId,
            category_id: parentCat.id,
            name: rawSub,
            sort_order: nextSubOrder++,
          });
        }
      }

      if (missingSubRows.length > 0) {
        const { data: insertedSubs, error: insSubErr } = await supabase
          .from('product_subcategories')
          .insert(missingSubRows)
          .select('id, store_id, category_id, name, sort_order, created_at');

        if (!insSubErr && insertedSubs) {
          loadedSubs = [...loadedSubs, ...insertedSubs];
        }
      }

      if (missingCatNames.length > 0 || missingSubRows.length > 0) {
        setSyncingNote(
          `Synced ${missingCatNames.length} category tag(s) and ${missingSubRows.length} subcategory tag(s) from Product Master.`
        );
        setTimeout(() => setSyncingNote(null), 4000);
      }

      setCategories(loadedCats);
      setSubcategories(loadedSubs);
      setProducts(loadedProds);
    } catch (err: any) {
      console.error('[ProductCategories] Load error:', err);
      showToast('error', err?.message || 'Failed to load store categories.');
    } finally {
      setLoading(false);
    }
  }, [storeId, showToast]);

  useEffect(() => {
    void loadDataAndAutoSync();
  }, [loadDataAndAutoSync]);

  // Derived KPI metrics & lookup maps
  const { uncategorizedCount, catCounts, subCounts, subsByCategoryId } = useMemo(() => {
    let uncat = 0;
    const cMap = new Map<string, number>();
    const sMap = new Map<string, number>();

    for (const p of products) {
      if (isUncategorizedCategory(p.category)) {
        uncat += 1;
      }
      const catKey = (p.category || '').trim().toLowerCase();
      if (catKey) {
        cMap.set(catKey, (cMap.get(catKey) || 0) + 1);
      }
      const subKey = (p.sub_category || '').trim().toLowerCase();
      if (catKey && subKey) {
        const composite = `${catKey}::${subKey}`;
        sMap.set(composite, (sMap.get(composite) || 0) + 1);
      }
    }

    const groupedSubs = new Map<string, ProductSubcategory[]>();
    for (const s of subcategories) {
      const list = groupedSubs.get(s.category_id) || [];
      list.push(s);
      groupedSubs.set(s.category_id, list);
    }

    return {
      uncategorizedCount: uncat,
      catCounts: cMap,
      subCounts: sMap,
      subsByCategoryId: groupedSubs,
    };
  }, [products, subcategories]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (activeFilterCategory) {
        const catMatch =
          (p.category || '').trim().toLowerCase() ===
          activeFilterCategory.name.trim().toLowerCase();
        if (!catMatch) return false;
        if (activeFilterSubcategory) {
          const subMatch =
            (p.sub_category || '').trim().toLowerCase() ===
            activeFilterSubcategory.name.trim().toLowerCase();
          if (!subMatch) return false;
        }
      }
      if (productFilter === 'uncategorized' && !isUncategorizedCategory(p.category)) {
        return false;
      }
      if (productFilter === 'no_sub' && (p.sub_category || '').trim() !== '') {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.sub_category || '').toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, productFilter, activeFilterCategory, activeFilterSubcategory]);

  const pickedProductSet = useMemo(() => new Set(pickedProductIds), [pickedProductIds]);

  const togglePickProduct = (productId: string) => {
    setPickedSubcategoryId(null);
    setPickedProductIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const pickedSubcategoryObj = useMemo(
    () => subcategories.find((s) => s.id === pickedSubcategoryId) || null,
    [subcategories, pickedSubcategoryId]
  );

  // Open Create / Edit Category Modal
  const openCreateCategoryModal = () => {
    setEditingCategory(null);
    setCategoryNameInput('');
    setCategoryIconInput('Package');
    setCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat: ProductCategory) => {
    setEditingCategory(cat);
    setCategoryNameInput(cat.name);
    setCategoryIconInput(cat.icon_key || guessCategoryIconKey(cat.name));
    setCategoryModalOpen(true);
  };

  // Save Category (Create or Rename + Cascade `public.products.category`)
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) return;
    const trimmed = categoryNameInput.trim();
    if (!trimmed) return;

    const duplicate = categories.find(
      (c) =>
        c.name.trim().toLowerCase() === trimmed.toLowerCase() &&
        c.id !== editingCategory?.id
    );
    if (duplicate) {
      showToast('error', `Category "${duplicate.name}" already exists.`);
      return;
    }

    setSavingCategory(true);
    try {
      if (editingCategory) {
        const oldName = editingCategory.name;
        const { data: updatedCat, error: updErr } = await supabase
          .from('product_categories')
          .update({
            name: trimmed,
            icon_key: categoryIconInput,
          })
          .eq('id', editingCategory.id)
          .eq('store_id', storeId)
          .select('id, store_id, name, icon_key, sort_order, created_at')
          .single();

        if (updErr) throw updErr;

        if (oldName !== trimmed) {
          const { error: cascadeErr } = await supabase
            .from('products')
            .update({ category: trimmed })
            .eq('store_id', storeId)
            .eq('category', oldName);

          if (cascadeErr) throw cascadeErr;

          setProducts((prev) =>
            prev.map((p) => (p.category === oldName ? { ...p, category: trimmed } : p))
          );
        }

        setCategories((prev) =>
          prev.map((c) => (c.id === editingCategory.id ? updatedCat : c))
        );
        showToast('success', `Updated category "${trimmed}" across catalog.`);
      } else {
        const nextSort =
          categories.reduce((max, c) => Math.max(max, Number(c.sort_order) || 0), 0) + 1;
        const { data: insertedCat, error: insErr } = await supabase
          .from('product_categories')
          .insert({
            store_id: storeId,
            name: trimmed,
            icon_key: categoryIconInput,
            sort_order: nextSort,
          })
          .select('id, store_id, name, icon_key, sort_order, created_at')
          .single();

        if (insErr) throw insErr;

        setCategories((prev) => [...prev, insertedCat]);
        showToast('success', `Category "${trimmed}" created.`);
      }

      setCategoryModalOpen(false);
    } catch (err: any) {
      console.error('[ProductCategories] Save category error:', err);
      showToast('error', err?.message || 'Could not save category.');
    } finally {
      setSavingCategory(false);
    }
  };

  // Reorder Category sort_order cleanly
  const handleMoveCategoryOrder = async (index: number, direction: 'up' | 'down') => {
    if (!storeId) return;
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= categories.length) return;

    const reordered = [...categories];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIndex, 0, moved);

    const updatedWithSort = reordered.map((cat, idx) => ({
      ...cat,
      sort_order: idx + 1,
    }));
    setCategories(updatedWithSort);

    try {
      await Promise.all(
        updatedWithSort.map((cat) =>
          supabase
            .from('product_categories')
            .update({ sort_order: cat.sort_order })
            .eq('id', cat.id)
            .eq('store_id', storeId)
        )
      );
    } catch (err: any) {
      console.warn('[ProductCategories] Sort order update note:', err?.message);
    }
  };

  // Delete Category + reset affected `public.products` to category='General', sub_category=null
  const handleDeleteCategory = async (cat: ProductCategory) => {
    if (!storeId) return;
    const count = catCounts.get(cat.name.trim().toLowerCase()) || 0;
    const msg =
      count > 0
        ? `Delete "${cat.name}"? ${count} product(s) will be moved to "General" with no subcategory.`
        : `Delete category "${cat.name}" and its subcategories?`;
    if (!window.confirm(msg)) return;

    try {
      const { error: prodResetErr } = await supabase
        .from('products')
        .update({ category: 'General', sub_category: null })
        .eq('store_id', storeId)
        .eq('category', cat.name);

      if (prodResetErr) throw prodResetErr;

      await supabase
        .from('product_subcategories')
        .delete()
        .eq('store_id', storeId)
        .eq('category_id', cat.id);

      const { error: delCatErr } = await supabase
        .from('product_categories')
        .delete()
        .eq('id', cat.id)
        .eq('store_id', storeId);

      if (delCatErr) throw delCatErr;

      setProducts((prev) =>
        prev.map((p) =>
          p.category === cat.name ? { ...p, category: 'General', sub_category: null } : p
        )
      );
      setSubcategories((prev) => prev.filter((s) => s.category_id !== cat.id));
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      if (pickedSubcategoryObj?.category_id === cat.id) {
        setPickedSubcategoryId(null);
      }
      if (activeFilterCategory?.id === cat.id) {
        setActiveFilterCategory(null);
        setActiveFilterSubcategory(null);
      }
      showToast('success', `Deleted "${cat.name}" and reset ${count} item(s) to General.`);
    } catch (err: any) {
      console.error('[ProductCategories] Delete category error:', err);
      showToast('error', err?.message || 'Could not delete category.');
    }
  };

  // Add Subcategory inside a Category card
  const handleCreateSubcategory = async (cat: ProductCategory) => {
    if (!storeId) return;
    const trimmed = newSubName.trim();
    if (!trimmed) return;

    const existingSubs = subsByCategoryId.get(cat.id) || [];
    const dup = existingSubs.find(
      (s) => s.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (dup) {
      showToast('error', `Subcategory "${dup.name}" already exists inside ${cat.name}.`);
      return;
    }

    setSavingNewSub(true);
    try {
      const nextSort =
        existingSubs.reduce((max, s) => Math.max(max, Number(s.sort_order) || 0), 0) + 1;
      const { data: insertedSub, error } = await supabase
        .from('product_subcategories')
        .insert({
          store_id: storeId,
          category_id: cat.id,
          name: trimmed,
          sort_order: nextSort,
        })
        .select('id, store_id, category_id, name, sort_order, created_at')
        .single();

      if (error) throw error;

      setSubcategories((prev) => [...prev, insertedSub]);
      setAddingSubForCatId(null);
      setNewSubName('');
      showToast('success', `Added subcategory "${trimmed}" to ${cat.name}.`);
    } catch (err: any) {
      console.error('[ProductCategories] Create subcategory error:', err);
      showToast('error', err?.message || 'Could not add subcategory.');
    } finally {
      setSavingNewSub(false);
    }
  };

  // Rename Subcategory + Cascade `public.products.sub_category`
  const handleSaveSubcategoryEdit = async (
    sub: ProductSubcategory,
    parentCategory: ProductCategory
  ) => {
    if (!storeId) return;
    const trimmed = editingSubName.trim();
    if (!trimmed) return;
    if (trimmed === sub.name) {
      setEditingSubId(null);
      return;
    }

    const siblings = subsByCategoryId.get(parentCategory.id) || [];
    const dup = siblings.find(
      (s) => s.id !== sub.id && s.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (dup) {
      showToast('error', `Subcategory "${dup.name}" already exists in ${parentCategory.name}.`);
      return;
    }

    setSavingEditSub(true);
    try {
      const oldSubName = sub.name;
      const { data: updatedSub, error: updErr } = await supabase
        .from('product_subcategories')
        .update({ name: trimmed })
        .eq('id', sub.id)
        .eq('store_id', storeId)
        .select('id, store_id, category_id, name, sort_order, created_at')
        .single();

      if (updErr) throw updErr;

      const { error: cascadeErr } = await supabase
        .from('products')
        .update({ sub_category: trimmed })
        .eq('store_id', storeId)
        .eq('category', parentCategory.name)
        .eq('sub_category', oldSubName);

      if (cascadeErr) throw cascadeErr;

      setSubcategories((prev) => prev.map((s) => (s.id === sub.id ? updatedSub : s)));
      setProducts((prev) =>
        prev.map((p) =>
          p.category === parentCategory.name && p.sub_category === oldSubName
            ? { ...p, sub_category: trimmed }
            : p
        )
      );
      setEditingSubId(null);
      showToast('success', `Renamed subcategory to "${trimmed}".`);
    } catch (err: any) {
      console.error('[ProductCategories] Rename subcategory error:', err);
      showToast('error', err?.message || 'Could not rename subcategory.');
    } finally {
      setSavingEditSub(false);
    }
  };

  // Delete Subcategory + Reset affected `public.products.sub_category = null`
  const handleDeleteSubcategory = async (
    sub: ProductSubcategory,
    parentCategory: ProductCategory
  ) => {
    if (!storeId) return;
    const count =
      subCounts.get(
        `${parentCategory.name.trim().toLowerCase()}::${sub.name.trim().toLowerCase()}`
      ) || 0;
    const msg =
      count > 0
        ? `Delete subcategory "${sub.name}"? ${count} product(s) will keep "${parentCategory.name}" with no subcategory.`
        : `Delete subcategory "${sub.name}"?`;
    if (!window.confirm(msg)) return;

    try {
      const { error: prodResetErr } = await supabase
        .from('products')
        .update({ sub_category: null })
        .eq('store_id', storeId)
        .eq('category', parentCategory.name)
        .eq('sub_category', sub.name);

      if (prodResetErr) throw prodResetErr;

      const { error: delErr } = await supabase
        .from('product_subcategories')
        .delete()
        .eq('id', sub.id)
        .eq('store_id', storeId);

      if (delErr) throw delErr;

      setProducts((prev) =>
        prev.map((p) =>
          p.category === parentCategory.name && p.sub_category === sub.name
            ? { ...p, sub_category: null }
            : p
        )
      );
      setSubcategories((prev) => prev.filter((s) => s.id !== sub.id));
      if (pickedSubcategoryId === sub.id) {
        setPickedSubcategoryId(null);
      }
      showToast('success', `Deleted subcategory "${sub.name}".`);
    } catch (err: any) {
      console.error('[ProductCategories] Delete subcategory error:', err);
      showToast('error', err?.message || 'Could not delete subcategory.');
    }
  };

  // Core Mapping: Assign products to a Category (sub_category = null) or Subcategory
  const mapProductsToTarget = async (
    targetIds: string[],
    targetCategory: ProductCategory,
    targetSubcategory?: ProductSubcategory | null
  ) => {
    if (!storeId || targetIds.length === 0 || isApplyingDrop) return;
    setIsApplyingDrop(true);

    const nextCategory = targetCategory.name;
    const nextSub = targetSubcategory ? targetSubcategory.name : null;

    try {
      const { error } = await supabase
        .from('products')
        .update({ category: nextCategory, sub_category: nextSub })
        .in('id', targetIds)
        .eq('store_id', storeId);

      if (error) throw error;

      const idSet = new Set(targetIds);
      setProducts((prev) =>
        prev.map((p) =>
          idSet.has(p.id) ? { ...p, category: nextCategory, sub_category: nextSub } : p
        )
      );
      setPickedProductIds([]);
      showToast(
        'success',
        nextSub
          ? `Moved ${targetIds.length} item(s) to ${nextCategory} › ${nextSub}`
          : `Moved ${targetIds.length} item(s) to ${nextCategory}`
      );
    } catch (err: any) {
      console.error('[ProductCategories] Map products error:', err);
      showToast('error', err?.message || 'Failed to map products.');
    } finally {
      setIsApplyingDrop(false);
    }
  };

  // Move a Subcategory (and all its products) to another Category
  const moveSubcategoryToCategory = async (
    subcategoryId: string,
    targetCategory: ProductCategory
  ) => {
    if (!storeId || isApplyingDrop) return;
    const sub = subcategories.find((s) => s.id === subcategoryId);
    if (!sub || sub.category_id === targetCategory.id) {
      setPickedSubcategoryId(null);
      return;
    }

    const sourceCategory = categories.find((c) => c.id === sub.category_id);
    const existingTargetSubs = subsByCategoryId.get(targetCategory.id) || [];
    if (
      existingTargetSubs.some(
        (s) => s.name.trim().toLowerCase() === sub.name.trim().toLowerCase()
      )
    ) {
      showToast('error', `"${sub.name}" already exists inside ${targetCategory.name}.`);
      setPickedSubcategoryId(null);
      return;
    }

    setIsApplyingDrop(true);
    try {
      const { data: updatedSub, error: subErr } = await supabase
        .from('product_subcategories')
        .update({ category_id: targetCategory.id })
        .eq('id', sub.id)
        .eq('store_id', storeId)
        .select('id, store_id, category_id, name, sort_order, created_at')
        .single();

      if (subErr) throw subErr;

      if (sourceCategory) {
        const { error: prodErr } = await supabase
          .from('products')
          .update({ category: targetCategory.name })
          .eq('store_id', storeId)
          .eq('category', sourceCategory.name)
          .eq('sub_category', sub.name);

        if (prodErr) throw prodErr;

        setProducts((prev) =>
          prev.map((p) =>
            p.category === sourceCategory.name && p.sub_category === sub.name
              ? { ...p, category: targetCategory.name }
              : p
          )
        );
      }

      setSubcategories((prev) => prev.map((s) => (s.id === sub.id ? updatedSub : s)));
      setPickedSubcategoryId(null);
      showToast(
        'success',
        `Moved subcategory "${sub.name}" to ${targetCategory.name}.`
      );
    } catch (err: any) {
      console.error('[ProductCategories] Move subcategory error:', err);
      showToast('error', err?.message || 'Failed to move subcategory.');
    } finally {
      setIsApplyingDrop(false);
    }
  };

  // Unified Drop Execution from Mouse Drag-and-Drop
  const handleDropOnCategory = async (
    e: React.DragEvent,
    targetCategory: ProductCategory
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);

    let payload: DragPayload = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw);
      } catch {}
    }
    setDragPayload(null);

    if (!payload) return;
    if (payload.type === 'products') {
      await mapProductsToTarget(payload.ids, targetCategory, null);
    } else if (payload.type === 'subcategory') {
      await moveSubcategoryToCategory(payload.subcategoryId, targetCategory);
    }
  };

  const handleDropOnSubcategory = async (
    e: React.DragEvent,
    parentCategory: ProductCategory,
    targetSubcategory: ProductSubcategory
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);

    let payload: DragPayload = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw);
      } catch {}
    }
    setDragPayload(null);

    if (!payload) return;
    if (payload.type === 'products') {
      await mapProductsToTarget(payload.ids, parentCategory, targetSubcategory);
    } else if (
      payload.type === 'subcategory' &&
      payload.sourceCategoryId !== parentCategory.id
    ) {
      await moveSubcategoryToCategory(payload.subcategoryId, parentCategory);
    }
  };

  const hasPickedItems = pickedProductIds.length > 0 || pickedSubcategoryId !== null;

  return (
    <div className="w-full max-w-full flex flex-col gap-3 md:h-[calc(100dvh-76px)] md:overflow-hidden">
      {/* ================= TOP HEADER & KPI BAR ================= */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#0F172A] tracking-tight truncate">
              Categories &amp; Subcategories Manager
            </h1>
            <p className="text-[11px] text-[#64748B] truncate">
              Drag &amp; drop or Pick &amp; drop items to organize your POS sidebar and Product Master
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* KPI Pills */}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-[#4338CA]">
            <span>{categories.length}</span>
            <span className="font-semibold text-indigo-700/80">Categories</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-teal-50 border border-teal-200 text-[11px] font-bold text-[#0D9488]">
            <span>{subcategories.length}</span>
            <span className="font-semibold text-teal-800/80">Subcategories</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-[#D97706]">
            <span>{uncategorizedCount}</span>
            <span className="font-semibold text-amber-800/80">Uncategorized / General</span>
          </span>

          <button
            type="button"
            onClick={openCreateCategoryModal}
            className="px-3.5 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Category</span>
          </button>
        </div>
      </div>

      {/* Feedback / Auto-Sync Banners */}
      {(feedback || syncingNote) && (
        <div className="shrink-0 space-y-1.5">
          {feedback && (
            <div
              className={`px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-teal-50 border-teal-200 text-[#0D9488]'
                  : 'bg-rose-50 border-rose-200 text-[#E11D48]'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="p-0.5 rounded hover:bg-white/60"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {syncingNote && (
            <div className="px-3.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-[#4338CA] text-[11px] font-semibold">
              {syncingNote}
            </div>
          )}
        </div>
      )}

      {/* High-Contrast Royal-Indigo Pick Banner */}
      {hasPickedItems && (
        <div className="shrink-0 bg-[#4338CA] text-white rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold min-w-0">
            <span className="truncate">
              {pickedSubcategoryObj
                ? `✋ Moving subcategory "${pickedSubcategoryObj.name}" — Click or Drop on any target Category card on the right`
                : `✋ ${pickedProductIds.length} item(s) picked — Click or Drop on any Category / Subcategory card on the right to map`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setPickedProductIds([]);
              setPickedSubcategoryId(null);
            }}
            className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold shrink-0 transition-colors"
          >
            Clear
          </button>
        </div>
      )}

      {/* ================= SPLIT 2-COLUMN WORKSPACE ================= */}
      {loading ? (
        <div className="flex-1 bg-white border border-slate-200 rounded-2xl flex items-center justify-center gap-2 text-xs text-[#64748B] p-12">
          <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
          <span>Loading store categories &amp; products...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0 overflow-hidden">
          {/* LEFT PANE (lg:col-span-5): Pickable Products Pool */}
          <div className="lg:col-span-5 flex flex-col min-h-[340px] md:min-h-0 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            {/* Search & Filter Header */}
            <div className="shrink-0 p-3 border-b border-slate-200 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                  Store Products Pool ({filteredProducts.length})
                </h2>
                {products.length === 0 && onNavigateToProducts && (
                  <button
                    type="button"
                    onClick={onNavigateToProducts}
                    className="text-[11px] font-semibold text-[#4338CA] hover:underline"
                  >
                    + Add Products
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product name, category, subcategory..."
                  className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                    aria-label="Clear product search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'All Items', count: products.length },
                  { id: 'uncategorized', label: 'Uncategorized / General', count: uncategorizedCount },
                  {
                    id: 'no_sub',
                    label: 'No Subcategory',
                    count: products.filter((p) => !(p.sub_category || '').trim()).length,
                  },
                ].map((f) => {
                  const active = productFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setProductFilter(f.id as any)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                        active
                          ? 'bg-[#4338CA] text-white border-[#4338CA]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {f.label} ({f.count})
                    </button>
                  );
                })}
              </div>

              {activeFilterCategory && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px]">
                  <span className="font-semibold text-[#4338CA] truncate">
                    Showing: {activeFilterCategory.name}
                    {activeFilterSubcategory ? ` › ${activeFilterSubcategory.name}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFilterCategory(null);
                      setActiveFilterSubcategory(null);
                    }}
                    className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-[#4338CA] hover:bg-indigo-100 font-bold shrink-0 inline-flex items-center gap-1"
                  >
                    <X className="w-3 h-3" />
                    <span>Show All</span>
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Pickable Products List */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
              {products.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Package className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-[#0F172A]">No products in store yet</p>
                  <p className="text-[11px] text-[#64748B]">
                    Add products in All Products to map them into categories and subcategories.
                  </p>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  No products match this filter.
                </div>
              ) : (
                filteredProducts.map((prod) => {
                  const isPicked = pickedProductSet.has(prod.id);
                  const catLabel = (prod.category || '').trim() || 'General';
                  const subLabel = (prod.sub_category || '').trim();

                  return (
                    <div
                      key={prod.id}
                      draggable
                      onDragStart={(e) => {
                        const dragIds =
                          isPicked && pickedProductIds.length > 0 ? pickedProductIds : [prod.id];
                        const payload: DragPayload = { type: 'products', ids: dragIds };
                        setDragPayload(payload);
                        e.dataTransfer.effectAllowed = 'move';
                        try {
                          e.dataTransfer.setData('application/json', JSON.stringify(payload));
                        } catch {}
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDragOverTarget(null);
                      }}
                      onClick={() => togglePickProduct(prod.id)}
                      className={`p-2.5 flex items-center gap-2.5 cursor-pointer select-none transition-colors ${
                        isPicked
                          ? 'bg-indigo-50/80 border-l-4 border-l-[#4338CA]'
                          : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0 cursor-grab" />

                      {/* 40x40 Product Thumbnail */}
                      <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                        {prod.image_url ? (
                          <img
                            src={prod.image_url}
                            alt={prod.name}
                            loading="lazy"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <Package className="w-4 h-4 text-slate-400" />
                        )}
                      </div>

                      {/* Product Details */}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#0F172A] truncate leading-tight">
                          {prod.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[10px] font-mono text-[#64748B]">
                            {prod.stock_qty} {(prod.unit || 'pcs').toUpperCase()}
                          </span>
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-700 max-w-[180px] truncate">
                            <span className="truncate">{catLabel}</span>
                            {subLabel && (
                              <>
                                <ChevronRight className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                                <span className="text-[#4338CA] font-semibold truncate">
                                  {subLabel}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Pick Button / Checkbox */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePickProduct(prod.id);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors shrink-0 flex items-center gap-1 ${
                          isPicked
                            ? 'bg-[#4338CA] text-white border-[#4338CA]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#4338CA] hover:text-[#4338CA]'
                        }`}
                      >
                        {isPicked && <Check className="w-3 h-3" />}
                        <span>{isPicked ? 'Picked' : 'Pick'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANE (lg:col-span-7): Category & Subcategory Drop Targets */}
          <div className="lg:col-span-7 flex flex-col min-h-0 overflow-y-auto space-y-3 pr-0.5 pb-4">
            {categories.length === 0 ? (
              <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA] mx-auto">
                  <FolderPlus className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">No Categories Created Yet</h3>
                  <p className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto">
                    Create categories and subcategories to organize your POS sidebar and Product Master dropdowns.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateCategoryModal}
                  className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Category</span>
                </button>
              </div>
            ) : (
              categories.map((cat, idx) => {
                const subs = subsByCategoryId.get(cat.id) || [];
                const count = catCounts.get(cat.name.trim().toLowerCase()) || 0;
                const isDraggedOverCat =
                  dragOverTarget?.type === 'category' && dragOverTarget.id === cat.id;
                const isSubPickedOtherCat =
                  pickedSubcategoryObj !== null && pickedSubcategoryObj.category_id !== cat.id;
                const isTapDropReady =
                  pickedProductIds.length > 0 || isSubPickedOtherCat;
                const highlightCard = isDraggedOverCat || isTapDropReady;
                const isFilteredCat =
                  activeFilterCategory?.id === cat.id && !activeFilterSubcategory;

                return (
                  <div
                    key={cat.id}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverTarget?.type !== 'category' || dragOverTarget.id !== cat.id) {
                        setDragOverTarget({ type: 'category', id: cat.id });
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverTarget((prev) =>
                          prev?.type === 'category' && prev.id === cat.id ? null : prev
                        );
                      }
                    }}
                    onDrop={(e) => void handleDropOnCategory(e, cat)}
                    onClick={() => {
                      if (pickedProductIds.length > 0) {
                        void mapProductsToTarget(pickedProductIds, cat, null);
                      } else if (isSubPickedOtherCat && pickedSubcategoryId) {
                        void moveSubcategoryToCategory(pickedSubcategoryId, cat);
                      } else {
                        setActiveFilterSubcategory(null);
                        setActiveFilterCategory((prev) =>
                          prev?.id === cat.id && !activeFilterSubcategory ? null : cat
                        );
                      }
                    }}
                    className={`rounded-2xl border-2 p-4 transition-all cursor-pointer ${
                      highlightCard
                        ? 'border-indigo-500 border-dashed bg-indigo-50/60 scale-[1.01] shadow-sm'
                        : isFilteredCat
                          ? 'border-[#4338CA] bg-indigo-50/40 ring-1 ring-indigo-200 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-indigo-300 shadow-2xs'
                    }`}
                  >
                    {/* Category Header Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 text-[#4338CA] flex items-center justify-center shrink-0">
                          {renderCategoryIcon(cat.icon_key, cat.name, 'w-4 h-4')}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-[#0F172A] truncate">
                              {cat.name}
                            </h3>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-mono font-bold text-[#0F172A]">
                              {count} {count === 1 ? 'item' : 'items'}
                            </span>
                          </div>
                          {isTapDropReady && (
                            <p className="text-[10px] font-semibold text-[#4338CA] mt-0.5">
                              {pickedSubcategoryObj
                                ? `Click or drop to move "${pickedSubcategoryObj.name}" here`
                                : `Click or drop here to assign ${pickedProductIds.length} item(s) to ${cat.name}`}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Category Actions */}
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => void handleMoveCategoryOrder(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 disabled:opacity-30 transition-colors"
                          title="Move Category Up in POS Sidebar"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMoveCategoryOrder(idx, 'down')}
                          disabled={idx === categories.length - 1}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 disabled:opacity-30 transition-colors"
                          title="Move Category Down in POS Sidebar"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingSubForCatId(cat.id);
                            setNewSubName('');
                          }}
                          className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Subcategory</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCategoryModal(cat)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-[#4338CA] border border-slate-200 transition-colors"
                          title="Edit Category Name & Icon"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCategory(cat)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-[#E11D48] border border-slate-200 transition-colors"
                          title="Delete Category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline + Add Subcategory Form inside Card */}
                    {addingSubForCatId === cat.id && (
                      <form
                        onClick={(e) => e.stopPropagation()}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleCreateSubcategory(cat);
                        }}
                        className="mt-3 flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={newSubName}
                          onChange={(e) => setNewSubName(e.target.value)}
                          placeholder={`New subcategory under ${cat.name}...`}
                          className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                        />
                        <button
                          type="submit"
                          disabled={savingNewSub || !newSubName.trim()}
                          className="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold disabled:opacity-50"
                        >
                          {savingNewSub ? 'Adding...' : 'Add'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingSubForCatId(null);
                            setNewSubName('');
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    )}

                    {/* Nested Subcategory Drop-Zone Chips */}
                    <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                      {subs.length === 0 ? (
                        <span className="text-[11px] text-[#64748B] italic">
                          No subcategories yet — drop items on card for category-level mapping or click + Subcategory
                        </span>
                      ) : (
                        subs.map((sub) => {
                          const subCount =
                            subCounts.get(
                              `${cat.name.trim().toLowerCase()}::${sub.name.trim().toLowerCase()}`
                            ) || 0;
                          const isEditingThisSub = editingSubId === sub.id;
                          const isSubDraggedOver =
                            dragOverTarget?.type === 'subcategory' &&
                            dragOverTarget.id === sub.id;
                          const isSubPicked = pickedSubcategoryId === sub.id;
                          const isFilteredSub = activeFilterSubcategory?.id === sub.id;
                          const subDropHighlight =
                            isSubDraggedOver || pickedProductIds.length > 0;

                          if (isEditingThisSub) {
                            return (
                              <form
                                key={sub.id}
                                onClick={(e) => e.stopPropagation()}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSaveSubcategoryEdit(sub, cat);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-white border border-[#4338CA] shadow-xs"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingSubName}
                                  onChange={(e) => setEditingSubName(e.target.value)}
                                  className="w-28 text-xs font-semibold text-[#0F172A] focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={savingEditSub}
                                  className="p-0.5 text-[#0D9488] hover:bg-teal-50 rounded"
                                  title="Save Subcategory Name"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSubId(null)}
                                  className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            );
                          }

                          return (
                            <div
                              key={sub.id}
                              draggable
                              onDragStart={(e) => {
                                e.stopPropagation();
                                const payload: DragPayload = {
                                  type: 'subcategory',
                                  subcategoryId: sub.id,
                                  sourceCategoryId: cat.id,
                                };
                                setDragPayload(payload);
                                e.dataTransfer.effectAllowed = 'move';
                                try {
                                  e.dataTransfer.setData(
                                    'application/json',
                                    JSON.stringify(payload)
                                  );
                                } catch {}
                              }}
                              onDragEnd={() => {
                                setDragPayload(null);
                                setDragOverTarget(null);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = 'move';
                                if (
                                  dragOverTarget?.type !== 'subcategory' ||
                                  dragOverTarget.id !== sub.id
                                ) {
                                  setDragOverTarget({ type: 'subcategory', id: sub.id });
                                }
                              }}
                              onDragLeave={(e) => {
                                e.stopPropagation();
                                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                  setDragOverTarget((prev) =>
                                    prev?.type === 'subcategory' && prev.id === sub.id
                                      ? null
                                      : prev
                                  );
                                }
                              }}
                              onDrop={(e) => void handleDropOnSubcategory(e, cat, sub)}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (pickedProductIds.length > 0) {
                                  void mapProductsToTarget(pickedProductIds, cat, sub);
                                } else if (activeFilterSubcategory?.id === sub.id) {
                                  setActiveFilterCategory(null);
                                  setActiveFilterSubcategory(null);
                                } else {
                                  setActiveFilterCategory(cat);
                                  setActiveFilterSubcategory(sub);
                                }
                              }}
                              className={`group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition-all select-none cursor-pointer ${
                                isSubPicked
                                  ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                                  : subDropHighlight
                                    ? 'border-indigo-500 border-dashed bg-indigo-50/80 text-[#4338CA] scale-[1.02]'
                                    : isFilteredSub
                                      ? 'border-[#4338CA] bg-indigo-50 text-[#4338CA] ring-1 ring-indigo-200 shadow-2xs'
                                      : 'bg-slate-50 border-slate-200 text-[#0F172A] hover:border-indigo-300'
                              }`}
                            >
                              <GripVertical
                                className={`w-3 h-3 shrink-0 cursor-grab ${
                                  isSubPicked ? 'text-indigo-200' : 'text-slate-400'
                                }`}
                              />
                              <span className="font-semibold">{sub.name}</span>
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                                  isSubPicked
                                    ? 'bg-white/20 text-white'
                                    : isFilteredSub
                                      ? 'bg-white border border-indigo-200 text-[#4338CA]'
                                      : 'bg-white border border-slate-200 text-[#64748B]'
                                }`}
                              >
                                {subCount}
                              </span>

                              {pickedProductIds.length === 0 && (
                                <div
                                  className="inline-flex items-center gap-0.5 ml-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSubId(sub.id);
                                      setEditingSubName(sub.name);
                                    }}
                                    className={`p-0.5 rounded transition-colors ${
                                      isSubPicked
                                        ? 'text-white hover:bg-white/20'
                                        : 'text-slate-400 hover:text-[#4338CA] hover:bg-indigo-50'
                                    }`}
                                    title="Edit subcategory name"
                                    aria-label={`Edit ${sub.name}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteSubcategory(sub, cat)}
                                    className={`p-0.5 rounded transition-colors ${
                                      isSubPicked
                                        ? 'text-white hover:bg-white/20'
                                        : 'text-slate-400 hover:text-[#E11D48] hover:bg-rose-50'
                                    }`}
                                    title="Delete subcategory"
                                    aria-label={`Delete ${sub.name}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ================= CREATE / EDIT CATEGORY MODAL ================= */}
      {categoryModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] bg-slate-800/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[90dvh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#0F172A]">
              <div className="shrink-0 px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-[#4338CA]">
                    {renderCategoryIcon(categoryIconInput, categoryNameInput, 'w-4 h-4')}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      {editingCategory ? 'Edit Category' : 'Create New Category'}
                    </h3>
                    <p className="text-[11px] text-[#64748B]">
                      Pick an icon &amp; name synced to POS &amp; Product Master
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveCategory} className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                      Category Name *
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={categoryNameInput}
                      onChange={(e) => setCategoryNameInput(e.target.value)}
                      placeholder="e.g. Beverages & Tea"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-[#0F172A] placeholder-slate-400 focus:outline-none focus:border-[#4338CA] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                      Choose Sidebar Icon
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {CATEGORY_ICON_OPTIONS.map((opt) => {
                        const IconComp = opt.Icon;
                        const isSelected = categoryIconInput === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setCategoryIconInput(opt.key)}
                            className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border text-[10px] font-semibold transition-all ${
                              isSelected
                                ? 'bg-indigo-50 border-[#4338CA] text-[#4338CA] ring-1 ring-indigo-200'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300'
                            }`}
                          >
                            <IconComp className="w-4 h-4" />
                            <span className="truncate max-w-full">{opt.key}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCategoryModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCategory || !categoryNameInput.trim()}
                    className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    {savingCategory ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <span>{editingCategory ? 'Save Changes' : 'Create Category'}</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ProductCategories;
