import { useContext, type ReactNode } from "react";
import { AppContext } from "../context.ts";
import { basicScreen } from "../navigation/state.ts";
import { isLoading, isLoggedIn, getLoginType } from "../service-state/state.ts";

export function Nav() {
  const { navigationState, navigate, state, dispatch } = useContext(AppContext);
  const loading = isLoading(state);
  const loggedIn = isLoggedIn(state);
  const loginType = getLoginType(state);
  return (
    <div className="shadow top-0 position-sticky bg-dark nav nav-pills d-flex flex-row flex-sm-column custom-nav align-items-center flex-nowrap">
      <NavItem
        disabled={!loggedIn}
        active={navigationState.screen === "kanban"}
        onClick={() => navigate(basicScreen("kanban"))}
      >
        <i className="bi bi-layout-three-columns fs-1" />
      </NavItem>
      <NavItem
        disabled={!loggedIn}
        active={navigationState.screen === "new job"}
        onClick={() => navigate(basicScreen("new job"))}
      >
        <i className="bi bi-plus-circle fs-1" />
      </NavItem>
      <NavItem
        disabled={loginType !== "master key"}
        active={navigationState.screen === "archive"}
        onClick={() => navigate(basicScreen("archive"))}
      >
        <i className="bi bi-archive fs-1" />
      </NavItem>
      <NavItem
        disabled={loginType !== "master key"}
        active={navigationState.screen === "bulk actions"}
        onClick={() => navigate(basicScreen("bulk actions"))}
      >
        <i className="bi bi-collection fs-1" />
      </NavItem>
      <div className="flex-grow-1"></div>
      {loading && (
        <div className="nav-item">
          <div className="nav-link p-0">
            <div className="spinner-border" role="status">
              <span className="visually-hidden">Loading...</span>
            </div>
          </div>
        </div>
      )}
      <NavItem
        active={navigationState.screen === "errors"}
        onClick={() => navigate(basicScreen("errors"))}
      >
        <i className="bi bi-exclamation-circle fs-1" />
      </NavItem>
      <NavItem
        active={navigationState.screen === "login"}
        onClick={() => navigate(basicScreen("login"))}
      >
        <i className="bi bi-key fs-1" />
      </NavItem>
      <NavItem onClick={() => dispatch({ type: "refresh" })}>
        <i className="bi bi-arrow-clockwise fs-1" />
      </NavItem>
    </div>
  );
}

function NavItem(props: {
  active?: boolean;
  disabled?: boolean;
  children?: ReactNode | ReactNode[];
  onClick?: () => void;
}) {
  return (
    <div className="nav-item">
      <a
        className={
          "nav-link" +
          ((props.active ?? false) ? " active rounded-0" : "") +
          ((props.disabled ?? false) ? " disabled" : "")
        }
        href="#"
        onClick={(e) => {
          e.preventDefault();
          if (!(props.disabled ?? false)) {
            props.onClick?.();
          }
        }}
      >
        {props.children}
      </a>
    </div>
  );
}
