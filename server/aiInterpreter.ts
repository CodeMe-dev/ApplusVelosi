import type { Express, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

export function registerAiInterpreterRoutes(app: Express) {
  app.post('/api/ai/interpret-table', async (req: Request, res: Response) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const existingTables = Array.isArray(req.body?.existingTables) ? req.body.existingTables : [];

      if (!prompt) {
        res.status(400).json({ error: 'Please provide a prompt describing the table you want to create.' });
        return;
      }

      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      let interpreted: any = null;

      if (apiKey) {
        try {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });

          const systemInstruction = `
You are an expert database architect for an HR management system.
Your task is to interpret a user's natural language request for a custom table or sub-table and return a JSON structure matching the requested table schema.
Available existing tables and their columns are provided in the context.
If the user wants a sub-table linked to a main table (e.g. employee performance, bonus, training, certifications), set tableKind to "sub", provide the matching parentTableId, and configure 'link' and 'lookup' columns referencing the main table's column IDs.
Column types allowed: "text", "number", "date", "link", "lookup".
Return strictly valid JSON matching the response schema.
`;

          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `User Prompt: "${prompt}"\n\nExisting Tables Context:\n${JSON.stringify(existingTables, null, 2)}`,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING, description: 'Table name' },
                  tableKind: { type: Type.STRING, description: '"main" or "sub"' },
                  parentTableId: { type: Type.STRING, description: 'ID of parent main table if sub' },
                  description: { type: Type.STRING, description: 'Short description of the table' },
                  columns: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING, description: 'Column header name' },
                        type: { type: Type.STRING, description: '"text", "number", "date", "link", or "lookup"' },
                        sourceTableId: { type: Type.STRING, description: 'Parent table ID for link/lookup' },
                        sourceColId: { type: Type.STRING, description: 'Source column ID for link' },
                        localMatchColId: { type: Type.STRING, description: 'Local column ID for lookup match' },
                        sourceMatchColId: { type: Type.STRING, description: 'Source match column ID for lookup' },
                        sourceReturnColId: { type: Type.STRING, description: 'Source return value column ID for lookup' },
                      },
                      required: ['label', 'type'],
                    },
                  },
                },
                required: ['name', 'tableKind', 'columns'],
              },
            },
          });

          if (response.text) {
            interpreted = JSON.parse(response.text);
          }
        } catch (apiErr) {
          console.warn('Gemini API call failed, falling back to local heuristic aiInterpreter:', apiErr);
        }
      }

      // Fallback heuristic aiInterpreter if AI API is unavailable or fails
      if (!interpreted || !interpreted.name || !Array.isArray(interpreted.columns)) {
        const lowerPrompt = prompt.toLowerCase();
        const isSub = lowerPrompt.includes('sub') || lowerPrompt.includes('linked') || lowerPrompt.includes('lookup') || existingTables.length > 0;
        const mainTable = existingTables[0];

        let name = 'Custom Table';
        if (lowerPrompt.includes('bonus')) name = 'Bonus Tracker';
        else if (lowerPrompt.includes('training')) name = 'Training & Certifications';
        else if (lowerPrompt.includes('performance')) name = 'Performance Review';
        else if (lowerPrompt.includes('allowance')) name = 'Allowance Tracker';
        else {
          const words = prompt.split(/\s+/).slice(0, 3).join(' ');
          name = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Custom Table';
        }

        if (isSub && mainTable) {
          const firstCol = mainTable.columns[0];
          const secondCol = mainTable.columns[1] || firstCol;
          interpreted = {
            name,
            tableKind: 'sub',
            parentTableId: mainTable.id,
            description: `Generated from prompt: "${prompt}"`,
            columns: [
              {
                label: firstCol ? firstCol.label : 'Employee Name',
                type: 'link',
                sourceTableId: mainTable.id,
                sourceColId: firstCol?.id || '',
              },
              {
                label: secondCol ? `${secondCol.label} (Lookup)` : 'Department',
                type: 'lookup',
                sourceTableId: mainTable.id,
                localMatchColId: 'col_match',
                sourceMatchColId: firstCol?.id || '',
                sourceReturnColId: secondCol?.id || '',
              },
              {
                label: 'Amount / Value',
                type: 'number',
              },
              {
                label: 'Date Assigned',
                type: 'date',
              },
            ],
          };
        } else {
          interpreted = {
            name,
            tableKind: 'main',
            description: `Generated from prompt: "${prompt}"`,
            columns: [
              { label: 'Name', type: 'text' },
              { label: 'Category', type: 'text' },
              { label: 'Value', type: 'number' },
              { label: 'Date', type: 'date' },
            ],
          };
        }
      }

      res.json({ table: interpreted });
    } catch (err) {
      console.error('aiInterpreter Error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to interpret table prompt with aiInterpreter.',
      });
    }
  });
}
