
import type {
    TransactionType,
    Category,
} from "@/types/api.types";

export type { Category };

export interface CategoriesResponse {
    categories: Category[];
}

export interface CategoryResponse {
    category: Category;
}

export interface CategoryQuery {
    type?: TransactionType;
}

export interface CreateCategoryRequest {
    name: string;
    type: TransactionType;
}

export interface UpdateCategoryRequest {
    id: string;
    body: {
        name: string;
    };
}
