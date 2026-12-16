import Foundation

/// Same public values every other Cap client already ships (anon key is meant to be public;
/// RLS on the server is what actually protects data). Mirrors Config.kt / Config.py.
enum Config {
    static let supabaseUrl = "https://qidrysnufungmwhlgkym.supabase.co"
    static let supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFpZHJ5c251ZnVuZ213aGxna3ltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MTkyMzcsImV4cCI6MjEwOTE5NTIzN30.IH3nQ_ucC1OnlXP7lTftzAiWS0jMu-ZoJCiWaMf4RdU"
    static let capChatBase = "https://cap-chat.capdeck-node.workers.dev"
}
