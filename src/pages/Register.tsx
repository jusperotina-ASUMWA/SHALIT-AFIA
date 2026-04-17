import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

const Register = () => {
  const [name, setName] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedClinicName = clinicName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();

    if (!trimmedName || !trimmedClinicName || !normalizedEmail) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (trimmedPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: trimmedPassword,
      options: {
        data: { name: trimmedName, clinic_name: trimmedClinicName },
        emailRedirectTo: window.location.origin,
      },
    });
    setLoading(false);

    if (error) {
      toast.error(error.message);
    } else if (data.user?.identities?.length === 0) {
      toast.error("An account with this email already exists. Please sign in instead.");
      navigate("/login");
    } else if (data.session) {
      toast.success("Account created successfully!");
      navigate("/");
    } else {
      toast.success("Account created! Check your email to confirm, or log in.");
      navigate("/login");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/10 via-background to-accent/10 p-3 sm:p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="px-4 text-center sm:px-6">
          <img
            src="/shalit-group.jpg"
            alt="Shalit Group"
            className="mx-auto mb-2 h-16 w-16 rounded-xl object-cover shadow-sm sm:h-20 sm:w-20"
          />
          <CardTitle className="text-xl font-bold sm:text-2xl">Create Account</CardTitle>
          <CardDescription className="text-xs sm:text-sm">Register your clinic on SHALIT AFIA</CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-5 sm:px-6">
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Your Name</Label>
              <Input id="name" placeholder="Dr. John" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="clinic">Clinic Name</Label>
              <Input id="clinic" placeholder="My Clinic" value={clinicName} onChange={(e) => setClinicName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="clinic@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Creating account..." : "Register"}
            </Button>
          </form>
          <div className="mt-4 text-center text-xs text-muted-foreground sm:text-sm">
            Already have an account?{" "}
            <Link to="/login" className="text-primary underline">
              Sign In
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Register;
