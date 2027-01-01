import { fetchJson } from "./utils.ts";

type AuthResponse = {
  access_token: string;
};

type UserResponse = {
  accounts: { slug: string }[];
};

type InvoiceResponse = {
  id: string;
  html_url: string;
  public_html_url: string;
  pdf_url: string;
  number: string;
};

type CreatedInvoice = Pick<InvoiceResponse, "id" | "pdf_url" | "number">;

export type TimeEntry = {
  name: string;
  durationInHours: number;
  countryCode: string;
};

type SubjectItem = {
  id: number;
  name: string;
  country: string;
  email: string;
};

export type InvoiceLine = {
  name: string;
  quantity: string;
  unit_name: string;
  unit_price: string;
  vat_rate?: string;
};

export type InvoicePayload = {
  subject_id: string;
  lines: InvoiceLine[];
  due: number;
  issued_on: string;
  taxable_fulfillment_due?: string;
};

const API_BASE = "https://app.fakturoid.cz/api/v3";
const DEFAULT_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json",
  "User-Agent": "clockify-to-fakturoid",
};

export function toLines(rows: TimeEntry[], rate: number): InvoiceLine[] {
  return rows.map((r) => ({
    name: r.name,
    quantity: r.durationInHours.toFixed(2),
    unit_name: "h",
    unit_price: rate.toFixed(2),
  }));
}

function linesTotal(lines: InvoiceLine[]): number {
  return lines.reduce((sum, l) => sum + Number(l.quantity) * Number(l.unit_price), 0);
}

export function toDiscountLine(lines: InvoiceLine[], discount: number): InvoiceLine {
  const total = linesTotal(lines);
  if (discount > total) {
    throw new Error(`Discount ${discount} CZK exceeds invoice total ${total.toFixed(2)} CZK`);
  }

  const percent = Math.round((discount / total) * 100);

  return {
    name: `Sleva ve výši ${percent}% z ceny`,
    unit_price: (-discount).toFixed(2),
  };
}

export class FakturoidClient {
  private constructor(private readonly accessToken: string) {}

  static async create(clientId: string, clientSecret: string): Promise<FakturoidClient> {
    const { access_token } = await fetchJson<AuthResponse>(`${API_BASE}/oauth/token`, {
      method: "POST",
      headers: {
        ...DEFAULT_HEADERS,
        Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      },
      body: JSON.stringify({ grant_type: "client_credentials" }),
    });

    return new FakturoidClient(access_token);
  }

  private async request<T>(url: string | URL, init?: RequestInit): Promise<T> {
    return await fetchJson<T>(url, {
      ...init,
      headers: {
        ...DEFAULT_HEADERS,
        Authorization: `Bearer ${this.accessToken}`,
      },
    });
  }

  async getUserSlug(): Promise<string> {
    const { accounts } = await this.request<UserResponse>(`${API_BASE}/user.json`);

    // parse
    const slugs = accounts.map((a) => a.slug);
    console.log({
      slugs,
      slug: slugs[0],
    });
    return slugs[0];
  }

  async searchSubjects(slug: string, query: string): Promise<SubjectsItem[]> {
    // user search endpoint to pre-filter
    const searchResult = await this.request<SubjectItem[]>(
      `${API_BASE}/accounts/${slug}/subjects.json?query=${encodeURIComponent(query)}`,
    );

    // parse - filter strictly only names containing cod
    const codSubjects = searchResult
      .filter((s) => s.name.includes(query))
      .map(({ id, name, country, email }) => ({ id, name, country, email }));

    console.table(codSubjects);
    return codSubjects;
  }

  async createInvoice(slug: string, payload: InvoicePayload): Promise<CreatedResponse> {
    const { id, html_url, public_html_url, pdf_url, number } = await this.request<InvoiceResponse>(
      `${API_BASE}/accounts/${slug}/invoices.json`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );

    // parse
    console.log({ id, html_url, public_html_url, pdf_url, number });
    return { id, pdf_url, number };
  }

  async downloadInvoicePdf(pdfUrl: string): Promise<Uint8Array> {
    const res = await fetch(pdfUrl, {
      headers: {
        ...DEFAULT_HEADERS,
        Authorization: `Bearer ${this.accessToken}`,
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${url}: ${await res.text()}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}
