import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "./ui/Button";

interface ErrorBoundaryProps {
  resetKey?: string | number;
  title?: string;
  children: ReactNode;
  extraAction?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: "" };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Deskflow UI ErrorBoundary:", error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: "" });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-red-500/12 text-red-700 dark:text-red-400">
          <AlertTriangle className="size-5" />
        </span>
        <div className="space-y-1">
          <div className="text-sm font-medium text-[var(--text-primary)]">
            {this.props.title ?? "页面加载失败"}
          </div>
          {this.state.errorMessage && (
            <p className="max-w-sm text-xs text-[var(--text-muted)] break-all">
              {this.state.errorMessage}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" variant="primary" onClick={this.handleRetry}>
            <RotateCcw className="size-3.5" />
            重试
          </Button>
          {this.props.extraAction}
        </div>
      </div>
    );
  }
}
