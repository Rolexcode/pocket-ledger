import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { requireFirebase } from "./firebase";
import type { CategoryKind, LedgerCategory } from "./types";

function categoryCollection(userId: string) {
  const { db } = requireFirebase();
  return collection(db, "users", userId, "categories");
}

export async function listCategories(userId: string): Promise<LedgerCategory[]> {
  const result = await getDocs(
    query(categoryCollection(userId), orderBy("position", "asc")),
  );

  return result.docs.map((item) => ({
    id: item.id,
    ...item.data(),
  })) as LedgerCategory[];
}

export async function saveCategory(
  userId: string,
  category: {
    id?: string;
    name: string;
    kind: CategoryKind;
    color?: string;
    icon?: string;
    position?: number;
  },
) {
  const name = category.name.trim();
  if (!name) throw new Error("Category name cannot be empty.");

  const { db } = requireFirebase();
  const ref = category.id
    ? doc(db, "users", userId, "categories", category.id)
    : doc(collection(db, "users", userId, "categories"));

  await setDoc(
    ref,
    {
      name,
      kind: category.kind,
      color: category.color ?? "#6B8F79",
      icon: category.icon ?? "circle",
      position: category.position ?? Date.now(),
      archived: false,
    },
    { merge: true },
  );

  return ref.id;
}

export async function archiveCategory(userId: string, categoryId: string) {
  const { db } = requireFirebase();
  await updateDoc(doc(db, "users", userId, "categories", categoryId), {
    archived: true,
  });
}

export async function deleteCategory(userId: string, categoryId: string) {
  const { db } = requireFirebase();
  await deleteDoc(doc(db, "users", userId, "categories", categoryId));
}
