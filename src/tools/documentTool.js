import { DynamicTool } from "@langchain/core/tools";
import fs from "fs/promises";
import path from "path";

export class DocumentTool extends DynamicTool {
  constructor(documentsPath = "./data/documents") {
    super({
      name: "document_search",
      description:
        "Search through economics books and documents for relevant information",
      func: async (arg) => {
        if (process.env.DEBUG_DOCUMENT_TOOL === "1") {
          try {
            const preview =
              typeof arg === "string"
                ? arg.slice(0, 120)
                : JSON.stringify(arg)?.slice(0, 200);
            console.warn(
              `[document_search] Raw tool arg type=${typeof arg} preview=${preview}`
            );
          } catch {}
        }

        const extractFirstString = (value) => {
          if (typeof value === "string") return value;
          if (value && typeof value === "object") {
            const candidates = [
              value.input,
              value.query,
              value.text,
              value.message,
              value.content,
              value.toolInput,
              value.args,
            ];
            for (const c of candidates) {
              const s = extractFirstString(c);
              if (typeof s === "string" && s.length > 0) return s;
            }
            const keys = Object.keys(value);
            for (const k of keys) {
              const s = extractFirstString(value[k]);
              if (typeof s === "string" && s.length > 0) return s;
            }
          }
          return "";
        };

        const extracted = extractFirstString(arg);
        return this._call({ query: extracted });
      },
    });

    this.documentsPath = path.resolve(process.cwd(), documentsPath);
  }

  async _call({ query }) {
    try {
      // Normalize and validate query input
      let normalizedQuery;
      if (typeof query === "string") {
        normalizedQuery = query;
      } else if (query && typeof query === "object") {
        // Handle common wrapper shapes from tool runners
        normalizedQuery =
          query.input ??
          query.text ??
          query.message ??
          query.query ??
          query.content ??
          "";
      } else {
        normalizedQuery = "";
      }
      normalizedQuery = String(normalizedQuery ?? "").trim();

      if (!normalizedQuery) {
        // Minimal debug to help diagnose input shape when empty
        if (process.env.DEBUG_DOCUMENT_TOOL === "1") {
          console.warn("[document_search] Empty normalized query received.");
        }
        return JSON.stringify(
          {
            message: "No query provided for document search.",
            suggestions:
              "Please enter a keyword or phrase to search in the documents.",
          },
          null,
          2
        );
      }

      // Get all text files
      const files = await fs.readdir(this.documentsPath);
      const textFiles = files
        .filter((file) => file.endsWith(".txt"))
        .map((file) => path.join(this.documentsPath, file));

      // Search through documents
      const results = [];
      const searchTerms = normalizedQuery.toLowerCase().split(/\s+/);

      for (const file of textFiles) {
        try {
          const content = await fs.readFile(file, "utf-8");
          const fileName = path.basename(file);

          // Simple keyword search
          const relevanceScore = this.calculateRelevance(
            content.toLowerCase(),
            searchTerms
          );

          if (relevanceScore > 0) {
            // Extract relevant paragraphs
            const paragraphs = content.split(/\n\s*\n/);
            const relevantParagraphs = paragraphs
              .filter((paragraph) =>
                searchTerms.some((term) =>
                  paragraph
                    .toLowerCase()
                    .includes(String(term ?? "").toLowerCase())
                )
              )
              .slice(0, 3); // Limit to 3 most relevant paragraphs

            if (relevantParagraphs.length > 0) {
              results.push({
                source: fileName,
                relevance: relevanceScore,
                content: relevantParagraphs.join("\n\n"),
                searchTerms: searchTerms,
              });
            }
          }
        } catch (error) {
          console.warn(
            `Warning: Could not read file ${file}: ${error.message}`
          );
        }
      }

      // Sort by relevance and limit results
      results.sort((a, b) => b.relevance - a.relevance);
      const topResults = results.slice(0, 3);

      if (topResults.length === 0) {
        return JSON.stringify(
          {
            message: "No relevant documents found for your query.",
            query: normalizedQuery,
            suggestions: "Try using different keywords or broader terms.",
          },
          null,
          2
        );
      }

      return JSON.stringify(
        {
          query: normalizedQuery,
          results: topResults.map((result) => ({
            source: result.source,
            relevance: result.relevance,
            content:
              result.content.substring(0, 500) +
              (result.content.length > 500 ? "..." : ""),
          })),
        },
        null,
        2
      );
    } catch (error) {
      throw new Error(`Error searching documents: ${error.message}`);
    }
  }

  calculateRelevance(content, searchTerms) {
    let score = 0;
    const words = content.split(/\s+/);

    for (const term of searchTerms) {
      const safeTerm = String(term ?? "").toLowerCase();
      if (!safeTerm) continue;
      const matches = words.filter((word) =>
        word.toLowerCase().includes(safeTerm)
      ).length;
      score += matches;
    }

    return score;
  }

  async searchDocuments(query) {
    return this._call({ query });
  }
}
